// Integration tests against the database functions (idempotency, coupon limit
// under concurrency, team link only with confirmed e-mail).
// They create and remove their own store, orders and accounts, so they run ONLY
// when explicitly enabled and ONLY against a local test backend:
//   VH_DB_TESTS=1 bun run test src/test/order-hardening.db.test.ts
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const url = process.env["SUPABASE_URL"] ?? "";
const serviceKey = process.env["SUPABASE_SERVICE_ROLE_KEY"] ?? "";
const anonKey = process.env["SUPABASE_PUBLISHABLE_KEY"] ?? "";
const isLocal = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(url);
const enabled = process.env["VH_DB_TESTS"] === "1" && isLocal && !!serviceKey && !!anonKey;

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
const run = Math.random().toString(36).slice(2, 10);
const estId = crypto.randomUUID();
const slug = `vh-teste-${run}`;
const customerA = crypto.randomUUID();
const customerB = crypto.randomUUID();
const order = (coupon = "", itemId = "p1") => ({
  name: "Cliente Teste",
  phone: "27999990000",
  type: "Retirada",
  address: "",
  payment: "Pix",
  notes: "",
  coupon,
  items: [{ id: itemId, qty: 2 }],
});
const key = () => crypto.randomUUID();

type Placed = { code: string; token: string; total: number; replayed?: boolean };

describe.skipIf(!enabled)("banco: pedidos, cupons e vínculo de equipe", () => {
  let admin: SupabaseClient;
  const userIds: string[] = [];

  const place = (k: string, o = order(), customer = customerA, email = "Cliente@Example.com") =>
    admin.rpc("place_order", {
      _slug: slug,
      _order: o,
      _idempotency_key: k,
      _customer_id: customer,
      _customer_email: email,
    });
  const ordersWhere = async (k: string) => {
    const { data, error } = await admin
      .from("orders")
      .select("code,tracking_token,data")
      .eq("establishment_id", estId)
      .eq("idempotency_key", k);
    if (error) throw new Error(error.message);
    return data;
  };
  const couponUsed = async (code: string) => {
    const { data, error } = await admin
      .from("establishment_data")
      .select("data")
      .eq("establishment_id", estId)
      .eq("collection", "coupons")
      .single();
    if (error) throw new Error(error.message);
    return Number(
      (data.data as { code: string; used: number }[]).find((c) => c.code === code)?.used,
    );
  };
  const authAdmin = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${url}/auth/v1/admin/${path}`, {
      method,
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) throw new Error(`auth admin ${path}: ${res.status} ${JSON.stringify(json)}`);
    return json;
  };

  beforeAll(async () => {
    admin = createClient(url, serviceKey, noSession);
    const est = await admin
      .from("establishments")
      .insert({ id: estId, slug, name: "Loja de teste", plan: "Administrativo" });
    if (est.error) throw new Error(est.error.message);
    const data = await admin.from("establishment_data").insert([
      {
        establishment_id: estId,
        collection: "products",
        data: [{ id: "p1", name: "Produto", price: 10, active: true }],
      },
      {
        establishment_id: estId,
        collection: "coupons",
        data: [
          { code: "LIMITE3", active: true, type: "percent", value: 10, limit: 3, used: 0 },
          { code: "UMAVEZ", active: true, type: "fixed", value: 5, limit: 10, used: 0 },
        ],
      },
    ]);
    if (data.error) throw new Error(data.error.message);
  });

  afterAll(async () => {
    await admin.from("orders").delete().eq("establishment_id", estId);
    await admin.from("establishment_members").delete().eq("establishment_id", estId);
    await admin.from("establishment_data").delete().eq("establishment_id", estId);
    await admin.from("establishments").delete().eq("id", estId);
    for (const id of userIds) await authAdmin("DELETE", `users/${id}`).catch(() => undefined);
  });

  it("repetição após sucesso devolve o mesmo pedido, sem criar outro nem gastar o cupom de novo", async () => {
    const k = key();
    const first = await place(k, order("UMAVEZ"));
    expect(first.error).toBeNull();
    const a = first.data as Placed;
    expect(a.total).toBe(15);
    const second = await place(k, order("UMAVEZ"));
    expect(second.error).toBeNull();
    const b = second.data as Placed;
    expect([b.code, b.token, b.total]).toEqual([a.code, a.token, a.total]);
    expect(b.replayed).toBe(true);
    const rows = await ordersWhere(k);
    expect(rows).toHaveLength(1);
    // Pedido e vínculo ao cliente gravados juntos, com dados vindos do servidor.
    const saved = rows[0]?.data as Record<string, unknown>;
    expect(saved["customerId"]).toBe(customerA);
    expect(saved["customerEmail"]).toBe("cliente@example.com");
    expect(await couponUsed("UMAVEZ")).toBe(1);
    // Nova tentativa intencional (nova chave) cria outro pedido.
    const other = await place(key());
    expect((other.data as Placed).code).not.toBe(a.code);
  });

  it("repetição após erro não deixa pedido parcial e a nova tentativa cria um único pedido", async () => {
    const k = key();
    const failed = await place(k, order("UMAVEZ", "produto-inexistente"));
    expect(failed.error?.message).toMatch(/não está mais disponível/);
    expect(await ordersWhere(k)).toHaveLength(0);
    const usedBefore = await couponUsed("UMAVEZ");
    const ok = await place(k, order("UMAVEZ"));
    expect(ok.error).toBeNull();
    const again = await place(k, order("UMAVEZ"));
    expect((again.data as Placed).code).toBe((ok.data as Placed).code);
    expect(await ordersWhere(k)).toHaveLength(1);
    expect(await couponUsed("UMAVEZ")).toBe(usedBefore + 1);
  });

  it("a mesma chave enviada em paralelo cria um único pedido", async () => {
    const k = key();
    const results = await Promise.all(Array.from({ length: 8 }, () => place(k)));
    expect(results.every((r) => !r.error)).toBe(true);
    expect(new Set(results.map((r) => (r.data as Placed).code)).size).toBe(1);
    expect(await ordersWhere(k)).toHaveLength(1);
  });

  it("a chave de um cliente não devolve o pedido para outro cliente", async () => {
    const k = key();
    expect((await place(k)).error).toBeNull();
    const other = await place(k, order(), customerB, "outro@example.com");
    expect(other.error?.message).toMatch(/Chave de tentativa inválida/);
    expect(await ordersWhere(k)).toHaveLength(1);
  });

  it("compras simultâneas não ultrapassam o limite do cupom", async () => {
    const results = await Promise.all(
      Array.from({ length: 12 }, () => place(key(), order("LIMITE3"))),
    );
    const ok = results.filter((r) => !r.error);
    const refused = results.filter((r) => r.error);
    expect(ok).toHaveLength(3);
    expect(refused).toHaveLength(9);
    expect(
      refused.every((r) => /Limite de uso do cupom atingido/.test(r.error?.message ?? "")),
    ).toBe(true);
    expect(ok.every((r) => (r.data as Placed).total === 18)).toBe(true);
    expect(await couponUsed("LIMITE3")).toBe(3);
    const { count } = await admin
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("establishment_id", estId)
      .eq("data->>coupon", "LIMITE3");
    expect(count).toBe(3);
  });

  it("a função antiga continua funcionando para o servidor e fechada para visitantes", async () => {
    const legacy = await admin.rpc("place_order", { _slug: slug, _order: order() });
    expect(legacy.error).toBeNull();
    expect((legacy.data as Placed).code).toMatch(/^WEB-\d{6}$/);
    const anon = createClient(url, anonKey, noSession);
    expect((await anon.rpc("place_order", { _slug: slug, _order: order() })).error).not.toBeNull();
    expect(
      (
        await anon.rpc("place_order", {
          _slug: slug,
          _order: order(),
          _idempotency_key: key(),
          _customer_id: customerA,
          _customer_email: "x@example.com",
        })
      ).error,
    ).not.toBeNull();
  });

  it("só vincula o membro da equipe quando o e-mail da conta está confirmado", async () => {
    const email = `vh-equipe-${run}@example.com`;
    const password = `T-${crypto.randomUUID()}`;
    const member = await admin
      .from("establishment_members")
      .insert({
        establishment_id: estId,
        email,
        name: "Membro",
        role: "Atendente",
        status: "Ativo",
      })
      .select("id")
      .single();
    if (member.error) throw new Error(member.error.message);
    const memberRow = async () => {
      const { data } = await admin
        .from("establishment_members")
        .select("user_id,role")
        .eq("id", member.data.id)
        .single();
      return data;
    };

    // Conta confirmada apenas para obter uma sessão válida.
    const created = await authAdmin("POST", "users", { email, password, email_confirm: true });
    const uid = String(created["id"]);
    userIds.push(uid);
    const signIn = await createClient(url, anonKey, noSession).auth.signInWithPassword({
      email,
      password,
    });
    if (signIn.error || !signIn.data.session)
      throw new Error(signIn.error?.message ?? "sem sessão");
    const asUser = createClient(url, anonKey, {
      ...noSession,
      global: { headers: { Authorization: `Bearer ${signIn.data.session.access_token}` } },
    });

    // A mesma conta (mesmo id) passa a existir com o e-mail NÃO confirmado.
    await authAdmin("DELETE", `users/${uid}`);
    const recreated = await authAdmin("POST", "users", {
      id: uid,
      email,
      password,
      email_confirm: false,
    });
    expect(recreated["id"]).toBe(uid);
    expect(recreated["email_confirmed_at"] ?? null).toBeNull();

    const unconfirmed = await asUser.rpc("vh_bootstrap");
    expect(unconfirmed.error).toBeNull();
    expect((await memberRow())?.user_id).toBeNull();

    // Depois de confirmado, o vínculo acontece e o papel não muda.
    await authAdmin("PUT", `users/${uid}`, { email_confirm: true });
    const confirmed = await asUser.rpc("vh_bootstrap");
    expect(confirmed.error).toBeNull();
    expect(await memberRow()).toEqual({ user_id: uid, role: "Atendente" });

    // Chamar de novo mantém o vínculo existente.
    expect((await asUser.rpc("vh_bootstrap")).error).toBeNull();
    expect(await memberRow()).toEqual({ user_id: uid, role: "Atendente" });
  });
});
