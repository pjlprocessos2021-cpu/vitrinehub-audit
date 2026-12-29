// Browser-only bridge between the prototype panel (public/vitrinehub/app.js) and Lovable Cloud.
// The panel keeps one in-memory object; this module builds it from the database on boot and
// writes back only what changed, per establishment, so row-level security isolates each store.
import { supabase as cloudClient } from "@/integrations/supabase/client";
import { asVh } from "@/vitrinehub/db-types";
import type { Json } from "@/integrations/supabase/types";

import { PLANS, isAccessActive, isPlanName, planLevel } from "./plans";

// Typed with the reference schema until the generated types carry the tables.
const supabase = asVh(cloudClient);

type Obj = Record<string, unknown>;

export type StoreAccess = {
  role: string;
  plan: string;
  active: boolean;
  subStatus: string;
  trialEnd: string;
  nextDue: string;
};

export type CloudCtx = {
  isPlatformAdmin: boolean;
  email: string;
  stores: Record<string, StoreAccess>;
};

export type VhCloud = {
  ctx: CloudCtx;
  load: () => Obj;
  save: (db: Obj) => void;
  pollOrders: () => Promise<Obj[]>;
  signOut: () => void;
};

declare global {
  interface Window {
    __vhCloud?: VhCloud;
    __vitrineHubLoaded?: boolean;
    toast?: (message: string) => void;
    render?: () => void;
  }
}

const BUCKET = "store-media";
const SIGNED_URL_SECONDS = 60 * 60 * 24 * 365 * 10;
const PLATFORM_ONLY = new Set(["payments", "trialEvents", "auditEvents", "signupRequests"]);
const MANAGER_ONLY = new Set([
  "coupons",
  "crmCampaigns",
  "suppliers",
  "recipes",
  "purchaseOrders",
  "supplierPriceHistory",
  "loyaltySettings",
]);
// Attendants may update operational records only. Keep this list narrow: unknown
// collections must never become writable merely because the plan includes them.
const ATTENDANT_WRITE = new Set(["orders", "customers"]);
// Explicit tenant collections. Unknown/future collections are denied by default for store roles.
const STORE_COLLECTIONS = new Set([
  "orders",
  "products",
  "customers",
  "coupons",
  "crmCampaigns",
  "crmCustomers",
  "deliveryEvents",
  "drivers",
  "inventoryItems",
  "inventoryMovements",
  "loyaltySettings",
  "notifications",
  "orderConsumption",
  "productionEvents",
  "purchaseOrders",
  "recipes",
  "supplierPriceHistory",
  "suppliers",
  "storeSettings",
]);
const QUIET = new Set([...PLATFORM_ONLY, "loyaltySettings", "notifications"]);
// Keys of the panel object that are not stored as one document per store and collection.
const NOT_DOCS = new Set([
  "stores",
  "orders",
  "plans",
  "subscriptions",
  "users",
  "settings",
  "storeSettings",
  "migrations",
  "loyaltySettings",
]);
const DEFAULT_SETTINGS = {
  minimum: 20,
  deliveryFee: 5,
  prep: 40,
  accepts: true,
  delivery: true,
  pickup: true,
  payments: ["PIX", "Dinheiro", "Cartão na entrega"],
};

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const asJson = (v: unknown): NonNullable<Json> => (v ?? {}) as NonNullable<Json>;

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

// The Data API caps each response, so read until a page comes back empty.
async function fetchAll<T>(page: (from: number, to: number) => Page<T>): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const { data, error } = await page(out.length, out.length + 999);
    if (error) throw new Error(error.message);
    const rows = data ?? [];
    if (rows.length === 0) return out;
    out.push(...rows);
  }
}

async function uploadDataUrl(storeId: string, folder: string, dataUrl: string): Promise<string> {
  const blob = await (await fetch(dataUrl)).blob();
  const ext = (blob.type.split("/")[1] ?? "webp").replace(/[^a-z0-9]/g, "") || "webp";
  const path = `${storeId}/${folder}/${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: blob.type });
  if (up.error) throw new Error("Não foi possível enviar a imagem: " + up.error.message);
  const signed = await supabase.storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
  if (signed.error) throw new Error("Não foi possível publicar a imagem: " + signed.error.message);
  return signed.data.signedUrl;
}

type Op = { json: string; run: () => Promise<string> };

export async function bootCloud(onSignOut: () => void): Promise<VhCloud> {
  const boot = await supabase.rpc("vh_bootstrap");
  if (boot.error) throw new Error(boot.error.message);
  const info = isObj(boot.data) ? boot.data : {};
  const isAdmin = info["is_platform_admin"] === true;
  const email = str(info["email"]);
  const userId = (await supabase.auth.getUser()).data.user?.id ?? "";

  const [ests, docs, orders, members, platform] = await Promise.all([
    fetchAll((f, t) =>
      supabase.from("establishments").select("*").order("created_at").order("id").range(f, t),
    ),
    fetchAll((f, t) =>
      supabase
        .from("establishment_data")
        .select("establishment_id,collection,data")
        .order("establishment_id")
        .order("collection")
        .range(f, t),
    ),
    fetchAll((f, t) =>
      supabase
        .from("orders")
        .select("establishment_id,code,tracking_token,data,created_at")
        .order("created_at")
        .order("id")
        .range(f, t),
    ),
    fetchAll((f, t) =>
      supabase.from("establishment_members").select("*").order("created_at").order("id").range(f, t),
    ),
    isAdmin
      ? fetchAll((f, t) => supabase.from("platform_data").select("key,data").order("key").range(f, t))
      : Promise.resolve([] as { key: string; data: Json }[]),
  ]);

  const knownStores = new Set(ests.map((e) => e.id));
  const memberIds = new Set<string>();
  const ctx: CloudCtx = { isPlatformAdmin: isAdmin, email, stores: {} };

  const db: Obj = {
    stores: [],
    products: [],
    orders: [],
    users: [],
    subscriptions: [],
    payments: [],
    plans: PLANS.map((p) => ({ ...p })),
    settings: structuredClone(DEFAULT_SETTINGS),
    storeSettings: {},
  };
  const list = (key: string): unknown[] => {
    const current = db[key];
    if (Array.isArray(current)) return current;
    const created: unknown[] = [];
    db[key] = created;
    return created;
  };

  for (const e of ests) {
    const profile = isObj(e.profile) ? e.profile : {};
    list("stores").push({ ...profile, id: e.id, name: e.name, slug: e.slug, plan: e.plan, status: e.status });
    const sub = isObj(e.subscription) ? e.subscription : {};
    list("subscriptions").push({
      amount: PLANS.find((p) => p.name === e.plan)?.price ?? 0,
      billingDay: 15,
      method: "Pix",
      lastPaid: "",
      notes: "",
      ...sub,
      id: str(sub["id"]) || "sub_" + e.id,
      storeId: e.id,
      plan: e.plan,
      status: e.sub_status,
      trialEndAt: new Date(e.trial_end).toISOString(),
      nextDue: e.next_due ?? "",
    });
    const mine = members.find((m) => m.establishment_id === e.id && m.user_id === userId);
    ctx.stores[e.id] = {
      role: isAdmin ? "Plataforma" : (mine?.role ?? "Visualizador"),
      plan: e.plan,
      active: isAccessActive({
        status: e.status,
        subStatus: e.sub_status,
        trialEnd: e.trial_end,
        nextDue: e.next_due,
      }),
      subStatus: e.sub_status,
      trialEnd: e.trial_end,
      nextDue: e.next_due ?? "",
    };
  }

  const storeSettings = db["storeSettings"] as Obj;
  for (const d of docs) {
    if (!knownStores.has(d.establishment_id)) continue;
    if (d.collection === "storeSettings") {
      storeSettings[d.establishment_id] = d.data;
    } else if (d.collection === "loyaltySettings") {
      if (!db["loyaltySettings"] && isObj(d.data)) db["loyaltySettings"] = d.data;
    } else if (Array.isArray(d.data)) {
      for (const item of d.data) {
        list(d.collection).push(isObj(item) ? { ...item, storeId: d.establishment_id } : item);
      }
    }
  }
  for (const p of platform) {
    if (Array.isArray(p.data)) list(p.key).push(...p.data);
  }

  const toOrder = (o: { establishment_id: string; code: string; tracking_token: string; data: Json }): Obj => ({
    ...(isObj(o.data) ? o.data : {}),
    id: o.code,
    storeId: o.establishment_id,
    trackingToken: o.tracking_token,
  });
  let lastSeen = new Date().toISOString();
  for (const o of orders) {
    if (!knownStores.has(o.establishment_id)) continue;
    list("orders").push(toOrder(o));
    if (o.created_at > lastSeen) lastSeen = o.created_at;
  }

  const setMembers = (rows: typeof members) => {
    memberIds.clear();
    db["users"] = rows
      .filter((m) => knownStores.has(m.establishment_id))
      .map((m) => {
        memberIds.add(m.id);
        return {
          id: m.id,
          storeId: m.establishment_id,
          name: m.name,
          email: m.email,
          phone: m.phone,
          role: m.role,
          status: m.status,
        };
      });
  };
  setMembers(members);

  // --- writing back -------------------------------------------------------------------------
  const saved = new Map<string, string>();
  const failed = new Map<string, string>();

  const canWrite = (storeId: string, collection: string): boolean => {
    if (isAdmin) return true;
    const access = ctx.stores[storeId];
    if (!access || !access.active || PLATFORM_ONLY.has(collection)) return false;
    if (!STORE_COLLECTIONS.has(collection)) return false;
    if (access.role === "Visualizador") return false;
    const manager = access.role === "Administrador da loja" || access.role === "Gerente";
    if (collection === "products" || collection === "storeSettings") return manager;
    if (planLevel(access.plan) < 3) return false;
    if (access.role === "Atendente") return ATTENDANT_WRITE.has(collection);
    if (manager) return !MANAGER_ONLY.has(collection);
    return false;
  };

  const storePayload = (s: Obj): Obj => {
    const profile: Obj = { ...s };
    for (const key of ["id", "name", "slug", "plan", "status"]) delete profile[key];
    const payload: Obj = { name: str(s["name"]), slug: str(s["slug"]), profile };
    if (isAdmin) {
      payload["plan"] = s["plan"];
      payload["status"] = s["status"];
    }
    return payload;
  };

  const refreshMembers = async () => {
    const rows = await fetchAll((f, t) =>
      supabase.from("establishment_members").select("*").order("created_at").order("id").range(f, t),
    );
    setMembers(rows);
    for (const key of [...saved.keys()]) if (key.startsWith("usr:")) saved.delete(key);
    for (const u of objs(db["users"])) saved.set("usr:" + str(u["id"]), JSON.stringify(userPayload(u)));
    window.render?.();
  };

  const saveStore = async (s: Obj): Promise<string> => {
    const id = str(s["id"]);
    const logo = str(s["logoUrl"]);
    const pendingLogo = logo.startsWith("data:") ? logo : "";
    if (!knownStores.has(id)) {
      const profile = { ...(storePayload(s)["profile"] as Obj) };
      if (pendingLogo) delete profile["logoUrl"];
      const created = await supabase.rpc("create_establishment", {
        _id: id,
        _name: str(s["name"]),
        _slug: str(s["slug"]),
        _profile: asJson(profile),
        _plan: str(s["plan"]),
      });
      if (created.error) {
        // The store exists only on this screen; reload so the panel matches the database again.
        setTimeout(() => window.location.reload(), 3500);
        throw new Error(created.error.message);
      }
      knownStores.add(id);
      const plan = isPlanName(s["plan"]) ? s["plan"] : "Administrativo";
      const trialEnd = new Date(Date.now() + 14 * 86400000).toISOString();
      ctx.stores[id] = {
        role: isAdmin ? "Plataforma" : "Administrador da loja",
        plan,
        active: true,
        subStatus: "Demonstração",
        trialEnd,
        nextDue: "",
      };
      await refreshMembers();
      if (!pendingLogo) return JSON.stringify(storePayload(s));
    }
    if (pendingLogo) s["logoUrl"] = await uploadDataUrl(id, "logo", pendingLogo);
    const payload = storePayload(s);
    const update = await supabase
      .from("establishments")
      .update({
        name: str(payload["name"]),
        slug: str(payload["slug"]),
        profile: asJson(payload["profile"]),
        ...(isAdmin && isPlanName(s["plan"]) ? { plan: s["plan"] } : {}),
        ...(isAdmin && str(s["status"]) ? { status: str(s["status"]) } : {}),
      })
      .eq("id", id)
      .select("id");
    if (update.error) throw new Error(update.error.message);
    if (update.data.length === 0) throw new Error("Você não tem permissão para alterar os dados desta loja.");
    const access = ctx.stores[id];
    if (access && isAdmin && isPlanName(s["plan"])) access.plan = s["plan"];
    return JSON.stringify(payload);
  };

  const saveSubscription = async (sub: Obj): Promise<string> => {
    const id = str(sub["storeId"]);
    const trialEnd = new Date(str(sub["trialEndAt"]));
    const nextDue = str(sub["nextDue"]);
    const update = await supabase
      .from("establishments")
      .update({
        subscription: asJson(sub),
        sub_status: str(sub["status"]) || "Pendente",
        next_due: /^\d{4}-\d{2}-\d{2}$/.test(nextDue) ? nextDue : null,
        ...(Number.isNaN(trialEnd.getTime()) ? {} : { trial_end: trialEnd.toISOString() }),
        ...(isPlanName(sub["plan"]) ? { plan: sub["plan"] } : {}),
      })
      .eq("id", id)
      .select("id");
    if (update.error) throw new Error(update.error.message);
    return JSON.stringify(sub);
  };

  function userPayload(u: Obj): Obj {
    return {
      establishment_id: str(u["storeId"]),
      email: str(u["email"]).trim().toLowerCase(),
      name: str(u["name"]),
      phone: str(u["phone"]),
      role: str(u["role"]),
      status: str(u["status"]) || "Ativo",
    };
  }

  const saveUser = async (u: Obj): Promise<string> => {
    const row = userPayload(u) as {
      establishment_id: string;
      email: string;
      name: string;
      phone: string;
      role: string;
      status: string;
    };
    const json = JSON.stringify(row);
    const id = str(u["id"]);
    try {
      if (memberIds.has(id)) {
        const update = await supabase.from("establishment_members").update(row).eq("id", id).select("id");
        if (update.error) throw new Error(update.error.message);
        if (update.data.length === 0) throw new Error("Somente o administrador da loja gerencia a equipe.");
      } else {
        const insert = await supabase.from("establishment_members").insert(row).select("id").single();
        if (insert.error) {
          throw new Error(
            insert.error.message.includes("row-level security")
              ? "Somente o administrador da loja gerencia a equipe."
              : insert.error.message,
          );
        }
        u["id"] = insert.data.id;
        memberIds.add(insert.data.id);
        saved.set("usr:" + insert.data.id, json);
      }
    } catch (error) {
      void refreshMembers();
      throw error;
    }
    return json;
  };

  const saveOrder = async (storeId: string, o: Obj): Promise<string> => {
    const token = str(o["trackingToken"]);
    const upsert = await supabase
      .from("orders")
      .upsert(
        {
          establishment_id: storeId,
          code: str(o["id"]),
          status: str(o["status"]) || "Novo",
          data: asJson(o),
          updated_at: new Date().toISOString(),
          ...(token.length >= 16 ? { tracking_token: token } : {}),
        },
        { onConflict: "establishment_id,code" },
      )
      .select("id");
    if (upsert.error) throw new Error(upsert.error.message);
    return JSON.stringify(o);
  };

  const saveDoc = async (storeId: string, collection: string, value: unknown): Promise<string> => {
    if (collection === "products") {
      for (const p of objs(value)) {
        const image = str(p["image"]);
        if (image.startsWith("data:")) p["image"] = await uploadDataUrl(storeId, "products", image);
      }
    }
    const upsert = await supabase
      .from("establishment_data")
      .upsert(
        { establishment_id: storeId, collection, data: asJson(value), updated_at: new Date().toISOString() },
        { onConflict: "establishment_id,collection" },
      )
      .select("collection");
    if (upsert.error) throw new Error(upsert.error.message);
    return JSON.stringify(value);
  };

  const savePlatformDoc = async (key: string, value: unknown): Promise<string> => {
    const upsert = await supabase
      .from("platform_data")
      .upsert({ key, data: asJson(value), updated_at: new Date().toISOString() }, { onConflict: "key" });
    if (upsert.error) throw new Error(upsert.error.message);
    return JSON.stringify(value);
  };

  const activeStoreId = (): string => {
    const select = document.getElementById("activeStore");
    const value = select instanceof HTMLSelectElement ? select.value : "";
    return value || str(objs(db["stores"])[0]?.["id"]);
  };

  let denied = false;
  const snapshot = (): Map<string, Op> => {
    const ops = new Map<string, Op>();
    const stores = objs(db["stores"]);
    const ids = new Set(stores.map((s) => str(s["id"])));
    const add = (key: string, value: unknown, run: () => Promise<string>) => {
      ops.set(key, { json: JSON.stringify(value), run });
    };
    const addDoc = (storeId: string, collection: string, value: unknown) => {
      const key = `doc:${storeId}:${collection}`;
      const json = JSON.stringify(value);
      if (!knownStores.has(storeId) || saved.get(key) === json) return;
      if (!canWrite(storeId, collection)) {
        if (!QUIET.has(collection) && failed.get(key) !== json) denied = true;
        failed.set(key, json);
        return;
      }
      ops.set(key, { json, run: () => saveDoc(storeId, collection, value) });
    };

    for (const s of stores) add("est:" + str(s["id"]), storePayload(s), () => saveStore(s));
    if (isAdmin) {
      for (const sub of objs(db["subscriptions"])) {
        if (ids.has(str(sub["storeId"]))) add("sub:" + str(sub["storeId"]), sub, () => saveSubscription(sub));
      }
    }
    for (const u of objs(db["users"])) {
      const storeId = str(u["storeId"]);
      if (!ids.has(storeId)) continue;
      if (isAdmin || ctx.stores[storeId]?.role === "Administrador da loja") {
        add("usr:" + str(u["id"]), userPayload(u), () => saveUser(u));
      }
    }
    for (const o of objs(db["orders"])) {
      const storeId = str(o["storeId"]);
      if (!knownStores.has(storeId) || !str(o["id"])) continue;
      const key = `ord:${storeId}:${str(o["id"])}`;
      const json = JSON.stringify(o);
      if (saved.get(key) === json) continue;
      if (!canWrite(storeId, "orders")) {
        if (failed.get(key) !== json) denied = true;
        failed.set(key, json);
        continue;
      }
      ops.set(key, { json, run: () => saveOrder(storeId, o) });
    }
    for (const [collection, value] of Object.entries(db)) {
      if (NOT_DOCS.has(collection) || !Array.isArray(value)) continue;
      const byStore = new Map<string, unknown[]>();
      const rest: unknown[] = [];
      for (const item of value) {
        const storeId = isObj(item) ? str(item["storeId"]) : "";
        if (storeId && ids.has(storeId)) byStore.set(storeId, [...(byStore.get(storeId) ?? []), item]);
        else rest.push(item);
      }
      for (const id of ids) {
        const items = byStore.get(id) ?? [];
        if (items.length > 0 || saved.has(`doc:${id}:${collection}`)) addDoc(id, collection, items);
      }
      if (isAdmin && (rest.length > 0 || saved.has("plat:" + collection))) {
        add("plat:" + collection, rest, () => savePlatformDoc(collection, rest));
      }
    }
    for (const [id, value] of Object.entries(isObj(db["storeSettings"]) ? db["storeSettings"] : {})) {
      if (ids.has(id)) addDoc(id, "storeSettings", value);
    }
    if (isObj(db["loyaltySettings"])) {
      const id = activeStoreId();
      if (id && ids.has(id)) addDoc(id, "loyaltySettings", db["loyaltySettings"]);
    }
    return ops;
  };

  // Everything read from the database counts as already saved.
  for (const [key, op] of snapshot()) saved.set(key, op.json);
  failed.clear();
  denied = false;

  const rank = (key: string) => (key.startsWith("est:") ? 0 : key.startsWith("sub:") ? 1 : 2);
  let busy = false;
  let again = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = async () => {
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    try {
      const ops = snapshot();
      const keys = [...ops.keys()].sort((a, b) => rank(a) - rank(b));
      const messages = new Set<string>();
      for (const key of keys) {
        const op = ops.get(key);
        if (!op || saved.get(key) === op.json || failed.get(key) === op.json) continue;
        try {
          saved.set(key, await op.run());
          failed.delete(key);
        } catch (error) {
          failed.set(key, op.json);
          const message = error instanceof Error ? error.message : String(error);
          messages.add(
            message.includes("row-level security")
              ? "Você não tem permissão para alterar isso. Nada foi salvo."
              : message,
          );
        }
      }
      if (denied) messages.add("Seu perfil ou plano não permite alterar isso. Nada foi salvo.");
      denied = false;
      if (messages.size > 0) window.toast?.([...messages].join(" "));
    } finally {
      busy = false;
      if (again) {
        again = false;
        void flush();
      }
    }
  };

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void flush();
  });

  return {
    ctx,
    load: () => db,
    save: () => {
      clearTimeout(timer);
      timer = setTimeout(() => void flush(), 250);
    },
    pollOrders: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select("establishment_id,code,tracking_token,data,created_at")
        .gt("created_at", lastSeen)
        .order("created_at")
        .order("id")
        .limit(200);
      if (error || !data) return [];
      const fresh: Obj[] = [];
      for (const row of data) {
        if (row.created_at > lastSeen) lastSeen = row.created_at;
        const key = `ord:${row.establishment_id}:${row.code}`;
        if (saved.has(key) || !knownStores.has(row.establishment_id)) continue;
        const order = toOrder(row);
        saved.set(key, JSON.stringify(order));
        fresh.push(order);
      }
      return fresh;
    },
    signOut: onSignOut,
  };
}
