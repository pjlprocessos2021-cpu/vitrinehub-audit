import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type FormEvent } from "react";

import { supabase as cloudClient } from "@/integrations/supabase/client";
import { asVh } from "@/vitrinehub/db-types";
import { prepareWhatsAppMessage } from "@/vitrinehub/whatsapp";
import { CustomerAccount, type CustomerProfile } from "@/components/storefront/CustomerAccount";
import { placeCustomerOrder } from "@/lib/customer.functions";
import { checkoutAttemptKey, clearCheckoutAttempt } from "@/vitrinehub/checkout-attempt";
import { CLOSED_ORDER_MESSAGE, formatOperatingHours, isStoreOpen } from "@/vitrinehub/operating-hours";
import { money, parseMenu, type MenuProduct, type PublicMenu } from "@/vitrinehub/public-types";

// Typed with the reference schema until the generated types carry the tables.
const supabase = asVh(cloudClient);

// Black or white text, whichever reads better on the store's own color.
function textOn(hex: string): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? "#111827" : "#ffffff";
}

const inputClass =
  "box-border w-full rounded-lg border border-solid border-border bg-background px-3 py-2.5 text-sm text-foreground outline-hidden focus:border-foreground";
const labelClass = "mb-1.5 block text-xs font-semibold text-muted-foreground";

type Placed = { code: string; token: string; total: number };

export function Storefront({ menu }: { menu: PublicMenu }) {
  const [liveMenu, setLiveMenu] = useState(menu);
  useEffect(() => setLiveMenu(menu), [menu]);
  useEffect(() => {
    const refresh = async () => {
      const result = await supabase.rpc("public_menu", { _slug: menu.store.slug });
      if (!result.error) {
        const nextMenu = parseMenu(result.data);
        if (nextMenu) setLiveMenu(nextMenu);
      }
    };
    const timer = window.setInterval(() => void refresh(), 60_000);
    return () => window.clearInterval(timer);
  }, [menu.store.slug]);

  const { store, settings } = liveMenu;
  const accent = store.color;
  const onAccent = textOn(accent);
  const menuDesign = settings.menuDesign;
  const [cart, setCart] = useState<Record<string, number>>(() => {
    if (typeof window === "undefined") return {};
    try {
      const saved = window.sessionStorage.getItem(`vitrinehub-cart:${menu.store.slug}`);
      return saved ? JSON.parse(saved) as Record<string, number> : {};
    } catch {
      return {};
    }
  });
  const [customerProfile, setCustomerProfile] = useState<CustomerProfile | null>(null);
  const [passwordRecovery, setPasswordRecovery] = useState(() => typeof window !== "undefined" && window.location.hash.includes("type=recovery"));
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setPasswordRecovery(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    try {
      window.sessionStorage.setItem(`vitrinehub-cart:${store.slug}`, JSON.stringify(cart));
    } catch {
      // Keep the in-memory cart if browser storage is unavailable.
    }
  }, [cart, store.slug]);
  const [category, setCategory] = useState("");
  const [type, setType] = useState(settings.delivery ? "Entrega" : "Retirada");
  const [payment, setPayment] = useState(settings.payments[0] ?? "");
  const [changeNeeded, setChangeNeeded] = useState("");
  const [changeAmount, setChangeAmount] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [placed, setPlaced] = useState<Placed | null>(null);
  const [clock, setClock] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const categories = useMemo(() => [...new Set(liveMenu.products.map((p) => p.category))], [liveMenu.products]);
  const visible = category ? liveMenu.products.filter((p) => p.category === category) : liveMenu.products;
  const lines = liveMenu.products
    .map((p) => ({ product: p, qty: cart[p.id] ?? 0 }))
    .filter((line) => line.qty > 0);
  const count = lines.reduce((sum, line) => sum + line.qty, 0);
  const itemsTotal = lines.reduce((sum, line) => sum + line.qty * line.product.price, 0);
  const fee = type === "Entrega" ? settings.deliveryFee : 0;
  const total = itemsTotal + fee;
  const paymentIsCash = payment.trim().toLocaleLowerCase("pt-BR") === "dinheiro";
  const storeOpen = isStoreOpen(settings.operatingHours, clock);
  const invalidSchedule = settings.operatingHoursConfigured && !settings.operatingHours;
  const outsideHours = invalidSchedule || storeOpen === false;
  const canOrder = liveMenu.cart && settings.accepts && !outsideHours && (settings.delivery || settings.pickup);

  const setQty = (product: MenuProduct, qty: number) => {
    setCart((current) => ({ ...current, [product.id]: Math.max(0, Math.min(99, qty)) }));
    setPlaced(null);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (outsideHours) {
      setError(CLOSED_ORDER_MESSAGE);
      return;
    }
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? "").trim();
    if (itemsTotal < settings.minimum) {
      setError(`O pedido mínimo é ${money(settings.minimum)}.`);
      return;
    }
    if (paymentIsCash && !changeNeeded) {
      setError("Informe se você precisa de troco.");
      return;
    }
    const parsedChange = Number(changeAmount.replace(",", "."));
    if (paymentIsCash && changeNeeded === "Sim" && (!changeAmount || !Number.isFinite(parsedChange) || parsedChange < total)) {
      setError(`Informe um valor de troco igual ou superior ao total do pedido (${money(total)}).`);
      return;
    }
    if (!customerProfile) {
      setError("Entre ou crie sua conta para concluir o pedido.");
      return;
    }
    const profileToSave: CustomerProfile = {
      fullName: field("name"),
      phone: field("phone"),
      postalCode: field("postalCode") || customerProfile.postalCode,
      street: field("street") || customerProfile.street,
      number: field("number") || customerProfile.number,
      complement: field("complement") || customerProfile.complement,
      neighborhood: field("neighborhood") || customerProfile.neighborhood,
      city: field("city") || customerProfile.city,
      state: field("state") || customerProfile.state,
    };
    const address = [profileToSave.street, profileToSave.number, profileToSave.complement, profileToSave.neighborhood, profileToSave.city, profileToSave.state, profileToSave.postalCode].filter(Boolean).join(", ");
    const paymentNotes = paymentIsCash
      ? `Pagamento em dinheiro. Precisa de troco: ${changeNeeded}.${changeNeeded === "Sim" ? ` Troco para: ${money(parsedChange)}.` : ""}`
      : "";
    const orderNotes = [field("notes"), paymentNotes].filter(Boolean).join("\n");
    setSending(true);
    const { data: authData } = await supabase.auth.getSession();
    if (!authData.session) {
      setSending(false);
      setCustomerProfile(null);
      setError("Sua sessão expirou. Entre novamente para continuar o pedido.");
      return;
    }
    const profileResult = await supabase.auth.updateUser({
      data: {
        full_name: profileToSave.fullName,
        phone: profileToSave.phone,
        postal_code: profileToSave.postalCode,
        street: profileToSave.street,
        number: profileToSave.number,
        complement: profileToSave.complement,
        neighborhood: profileToSave.neighborhood,
        city: profileToSave.city,
        state: profileToSave.state,
      },
    });
    if (profileResult.error) {
      setSending(false);
      setError(profileResult.error.message);
      return;
    }
    if (liveMenu.onlineOrders) {
      try {
        const order = {
          name: field("name"),
          phone: field("phone"),
          type,
          address,
          payment,
          notes: orderNotes,
          coupon: field("coupon"),
          items: lines.map((line) => ({ id: line.product.id, qty: line.qty })),
        };
        const attemptStore = (() => {
          try {
            return window.sessionStorage;
          } catch {
            return null;
          }
        })();
        const data = await placeCustomerOrder({
          data: {
            slug: store.slug,
            idempotencyKey: checkoutAttemptKey(store.slug, order, attemptStore),
            order,
          },
        });
        clearCheckoutAttempt(store.slug, attemptStore);
        setPlaced({ code: data.code ?? "", token: data.token ?? "", total: Number(data.total ?? total) });
        setCart({});
        try { window.sessionStorage.removeItem(`vitrinehub-cart:${store.slug}`); } catch { /* ignore */ }
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Não foi possível enviar o pedido. Tente novamente.");
      } finally {
        setSending(false);
      }
      return;
    }
    // Only plans that include WhatsApp may prepare or open a WhatsApp message.
    if (!liveMenu.whatsappEnabled) {
      setSending(false);
      setError("O plano contratado não inclui mensagens pelo WhatsApp.");
      return;
    }
    try {
      const prepared = prepareWhatsAppMessage({
        phone: store.whatsapp,
        templateId: "order_received",
        variables: {
          nome_loja: store.name,
          nome_cliente: field("name"),
          numero_pedido: "Pedido pelo cardápio",
          telefone_cliente: field("phone"),
          itens_pedido: lines.map((line) => `${line.qty}x ${line.product.name} - ${money(line.qty * line.product.price)}`).join("\n"),
          taxa_entrega: fee > 0 ? `Taxa de entrega: ${money(fee)}` : "",
          valor_total: money(total),
          forma_pagamento: payment,
          endereco_entrega: type === "Entrega" ? address : "Retirada no local",
          observacoes_pedido: orderNotes ? `Observações: ${orderNotes}` : "",
          telefone_loja: store.whatsapp,
        },
      });
      window.open(prepared.url, "_blank", "noopener,noreferrer");
      setSending(false);
    } catch (cause) {
      setSending(false);
      setError(cause instanceof Error ? cause.message : "Não foi possível preparar a mensagem do WhatsApp.");
    }
  };

  return (
    <div className={`min-h-screen font-sans text-foreground ${menuDesign === "mesa" ? "bg-amber-50" : menuDesign === "minimal" ? "bg-white" : "bg-muted"}`}>
      <header style={{ background: accent, color: onAccent }}>
        <div className={`mx-auto box-border flex max-w-5xl items-center gap-4 px-4 ${menuDesign === "mesa" ? "py-8 sm:py-12" : menuDesign === "minimal" ? "py-5 sm:py-7" : "py-7 sm:py-10"}`}>
          {store.logoUrl ? (
            <img
              src={store.logoUrl}
              alt={`Logotipo de ${store.name}`}
              width={72}
              height={72}
              fetchPriority="high"
              className="size-[72px] shrink-0 rounded-2xl bg-white object-cover"
            />
          ) : (
            <div className="grid size-[72px] shrink-0 place-items-center rounded-2xl bg-white/90 text-3xl text-black">
              {store.logo || "🏪"}
            </div>
          )}
          <div className="min-w-0">
            <h1 className="m-0 text-2xl leading-tight font-extrabold tracking-tight sm:text-4xl">{store.name}</h1>
            <p className="mt-1 mb-0 text-sm opacity-90">
              {[store.category, store.city].filter(Boolean).join(" • ")}
            </p>
            {store.address && <p className="mt-1 mb-0 text-xs opacity-80">{store.address}</p>}
          </div>
        </div>
      </header>

      <main className={`mx-auto box-border max-w-5xl px-4 pt-6 pb-32 ${menuDesign === "mesa" ? "max-w-6xl" : ""}`}>
        {!liveMenu.available ? (
          <p className="rounded-2xl bg-card p-8 text-center text-sm text-muted-foreground">
            Este cardápio está indisponível no momento.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {settings.operatingHoursConfigured && (
                <span className={"rounded-full px-3 py-1.5 font-bold " + (storeOpen ? "bg-emerald-100 text-emerald-800" : "bg-destructive/10 text-destructive")} role="status" aria-live="polite">
                  {storeOpen === true ? "ABERTO" : "FECHADO"}
                </span>
              )}
              {!settings.operatingHoursConfigured && (
                <span className="rounded-full bg-card px-3 py-1.5 font-semibold">HORÁRIOS NÃO CADASTRADOS</span>
              )}
              {liveMenu.cart && !settings.accepts && (
                <span className="rounded-full bg-card px-3 py-1.5 font-semibold text-destructive">
                  Loja não está recebendo pedidos agora
                </span>
              )}
              {liveMenu.cart && settings.prep > 0 && (
                <span className="rounded-full bg-card px-3 py-1.5">Preparo em cerca de {settings.prep} min</span>
              )}
              {liveMenu.cart && settings.delivery && (
                <span className="rounded-full bg-card px-3 py-1.5">Entrega {money(settings.deliveryFee)}</span>
              )}
              {liveMenu.cart && settings.pickup && <span className="rounded-full bg-card px-3 py-1.5">Retirada no local</span>}
              {liveMenu.cart && settings.minimum > 0 && (
                <span className="rounded-full bg-card px-3 py-1.5">Pedido mínimo {money(settings.minimum)}</span>
              )}
            </div>

            {settings.operatingHours && (
              <section className="mt-3 rounded-xl border border-solid border-border bg-card p-4" aria-label="Horário de funcionamento">
                <h2 className="m-0 text-sm font-bold">Horário de funcionamento</h2>
                <ul className="mt-2 mb-0 grid list-none gap-1 p-0 text-xs text-muted-foreground sm:grid-cols-2">
                  {formatOperatingHours(settings.operatingHours).map((line) => <li key={line}>{line}</li>)}
                </ul>
              </section>
            )}
            {outsideHours && (
              <p role="alert" className="mt-4 rounded-xl border border-solid border-destructive/30 bg-destructive/5 p-4 text-sm font-semibold text-destructive">
                {CLOSED_ORDER_MESSAGE}
              </p>
            )}

            {categories.length > 1 && (
              <nav aria-label="Categorias" className="mt-4 flex gap-2 overflow-x-auto pb-1">
                {["", ...categories].map((name) => {
                  const active = category === name;
                  return (
                    <button
                      key={name || "todas"}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setCategory(name)}
                      className="cursor-pointer rounded-full border border-solid border-border px-4 py-2 text-sm font-semibold whitespace-nowrap"
                      style={active ? { background: accent, color: onAccent, borderColor: accent } : { background: "var(--card)", color: "var(--foreground)" }}
                    >
                      {name || "Tudo"}
                    </button>
                  );
                })}
              </nav>
            )}

            {visible.length === 0 ? (
              <p className="mt-6 rounded-2xl bg-card p-8 text-center text-sm text-muted-foreground">
                Nenhum produto cadastrado ainda.
              </p>
            ) : (
              <ul className={`m-0 mt-5 grid list-none grid-cols-1 p-0 ${menuDesign === "mesa" ? "gap-2" : menuDesign === "minimal" ? "gap-1" : "gap-3 sm:grid-cols-2"}`}>
                {visible.map((product, index) => {
                  const qty = cart[product.id] ?? 0;
                  return (
                    <li
                      key={product.id}
                      className={`box-border grid grid-cols-[minmax(0,1fr)_auto] gap-3 bg-card ${menuDesign === "mesa" ? "rounded-xl border border-solid border-amber-200 p-3 shadow-sm" : menuDesign === "minimal" ? "rounded-none border-0 border-b border-solid border-border px-1 py-4" : "rounded-2xl border border-solid border-border p-3.5"}` }
                    >
                      <div className="flex min-w-0 flex-col">
                        <h2 className="m-0 text-base font-bold">{product.name}</h2>
                        {product.description && (
                          <p className="mt-1 mb-0 line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                            {product.description}
                          </p>
                        )}
                        <p className="mt-auto mb-0 pt-3 text-base font-extrabold">{money(product.price)}</p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end justify-between gap-2">
                        {product.image ? (
                          <img
                            src={product.image}
                            alt={product.name}
                            width={104}
                            height={104}
                            loading={index < 4 ? "eager" : "lazy"}
                            className={`${menuDesign === "minimal" ? "size-[72px]" : "size-[104px]"} rounded-xl bg-muted object-cover` }
                          />
                        ) : (
                          <div className={`${menuDesign === "minimal" ? "size-[72px]" : "size-[104px]"} rounded-xl bg-muted`} aria-hidden="true" />
                        )}
                        {canOrder &&
                          (qty === 0 ? (
                            <button
                              type="button"
                              onClick={() => setQty(product, 1)}
                              className="w-[104px] cursor-pointer rounded-lg border-0 px-3 py-2 text-sm font-bold"
                              style={{ background: accent, color: onAccent }}
                            >
                              Adicionar
                            </button>
                          ) : (
                            <div className="grid w-[104px] grid-cols-3 items-center overflow-hidden rounded-lg border border-solid border-border text-center text-sm font-bold">
                              <button
                                type="button"
                                aria-label={`Remover um ${product.name}`}
                                onClick={() => setQty(product, qty - 1)}
                                className="cursor-pointer border-0 bg-transparent py-2 text-base text-foreground"
                              >
                                −
                              </button>
                              <span>{qty}</span>
                              <button
                                type="button"
                                aria-label={`Adicionar mais um ${product.name}`}
                                onClick={() => setQty(product, qty + 1)}
                                className="cursor-pointer border-0 bg-transparent py-2 text-base text-foreground"
                              >
                                +
                              </button>
                            </div>
                          ))}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {placed && (
              <section
                aria-live="polite"
                className="mt-8 rounded-2xl border border-solid border-border bg-card p-6 text-center"
              >
                <h2 className="m-0 text-xl font-extrabold">Pedido {placed.code} enviado</h2>
                <p className="mt-2 mb-0 text-sm text-muted-foreground">
                  Total {money(placed.total)}. A loja já recebeu o seu pedido.
                </p>
                <Link
                  to="/acompanhar/$token"
                  params={{ token: placed.token }}
                  className="mt-4 inline-block rounded-lg px-5 py-3 text-sm font-bold no-underline"
                  style={{ background: accent, color: onAccent }}
                >
                  Acompanhar pedido
                </Link>
              </section>
            )}

            {(passwordRecovery || (canOrder && count > 0 && !customerProfile)) && (
              <div id="pedido" className="scroll-mt-6">
                <CustomerAccount
                  storeName={store.name}
                  slug={store.slug}
                  onAuthenticated={(profile) => {
                    setCustomerProfile(profile);
                    setError("");
                  }}
                />
              </div>
            )}
            {canOrder && count > 0 && customerProfile && (
              <section id="pedido" className="mt-8 rounded-2xl border border-solid border-border bg-card p-5 sm:p-6">
                <h2 className="m-0 text-xl font-extrabold">Seu pedido</h2>
                <ul className="m-0 mt-4 list-none p-0 text-sm">
                  {lines.map((line) => (
                    <li key={line.product.id} className="flex justify-between gap-3 border-0 border-b border-solid border-border py-2">
                      <span className="min-w-0">
                        {line.qty}x {line.product.name}
                      </span>
                      <b className="shrink-0">{money(line.qty * line.product.price)}</b>
                    </li>
                  ))}
                  {fee > 0 && (
                    <li className="flex justify-between gap-3 py-2 text-muted-foreground">
                      <span>Taxa de entrega</span>
                      <span>{money(fee)}</span>
                    </li>
                  )}
                  <li className="flex justify-between gap-3 py-2 text-base font-extrabold">
                    <span>Total</span>
                    <span>{money(total)}</span>
                  </li>
                </ul>

                <form onSubmit={(event) => void submit(event)} className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="sf-name" className={labelClass}>Seu nome</label>
                    <input id="sf-name" name="name" required minLength={2} maxLength={120} autoComplete="name" defaultValue={customerProfile.fullName} className={inputClass} />
                  </div>
                  <div>
                    <label htmlFor="sf-phone" className={labelClass}>Telefone / WhatsApp</label>
                    <input id="sf-phone" name="phone" required minLength={8} maxLength={30} inputMode="tel" autoComplete="tel" defaultValue={customerProfile.phone} className={inputClass} />
                  </div>
                  <div>
                    <label htmlFor="sf-type" className={labelClass}>Recebimento</label>
                    <select id="sf-type" value={type} onChange={(e) => setType(e.target.value)} className={inputClass}>
                      {settings.delivery && <option>Entrega</option>}
                      {settings.pickup && <option>Retirada</option>}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="sf-payment" className={labelClass}>Pagamento</label>
                    <select
                      id="sf-payment"
                      name="payment"
                      value={payment}
                      onChange={(event) => {
                        const nextPayment = event.target.value;
                        setPayment(nextPayment);
                        if (nextPayment.trim().toLocaleLowerCase("pt-BR") !== "dinheiro") {
                          setChangeNeeded("");
                          setChangeAmount("");
                        }
                      }}
                      className={inputClass}
                    >
                      {settings.payments.map((method) => <option key={method}>{method}</option>)}
                    </select>
                  </div>
                  {paymentIsCash && (
                    <div className="sm:col-span-2 rounded-xl border border-solid border-border bg-muted/40 p-3">
                      <label htmlFor="sf-change-needed" className={labelClass}>Precisa de troco? *</label>
                      <select
                        id="sf-change-needed"
                        value={changeNeeded}
                        required
                        onChange={(event) => {
                          setChangeNeeded(event.target.value);
                          if (event.target.value !== "Sim") setChangeAmount("");
                        }}
                        className={inputClass}
                      >
                        <option value="">Selecione uma opção</option>
                        <option value="Sim">Sim</option>
                        <option value="Não">Não</option>
                      </select>
                      {changeNeeded === "Sim" && (
                        <div className="mt-3">
                          <label htmlFor="sf-change-amount" className={labelClass}>Troco para quanto? *</label>
                          <input
                            id="sf-change-amount"
                            type="number"
                            min={total}
                            step="0.01"
                            required
                            value={changeAmount}
                            onChange={(event) => setChangeAmount(event.target.value)}
                            placeholder={`Valor mínimo: ${money(total)}`}
                            className={inputClass}
                          />
                          <p className="mt-1 mb-0 text-xs text-muted-foreground">Informe o valor da nota que será usada para pagar.</p>
                        </div>
                      )}
                    </div>
                  )}
                  {type === "Entrega" && (
                    <div className="sm:col-span-2">
                      <label htmlFor="sf-address" className={labelClass}>Endereço de entrega</label>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div><label htmlFor="sf-postal-code" className={labelClass}>CEP *</label><input id="sf-postal-code" name="postalCode" required maxLength={9} defaultValue={customerProfile.postalCode} autoComplete="postal-code" className={inputClass} /></div>
                        <div><label htmlFor="sf-street" className={labelClass}>Rua / Avenida *</label><input id="sf-street" name="street" required minLength={3} maxLength={120} defaultValue={customerProfile.street} autoComplete="street-address" className={inputClass} /></div>
                        <div><label htmlFor="sf-number" className={labelClass}>Número *</label><input id="sf-number" name="number" required maxLength={20} defaultValue={customerProfile.number} className={inputClass} /></div>
                        <div><label htmlFor="sf-complement" className={labelClass}>Complemento</label><input id="sf-complement" name="complement" maxLength={120} defaultValue={customerProfile.complement} className={inputClass} /></div>
                        <div><label htmlFor="sf-neighborhood" className={labelClass}>Bairro *</label><input id="sf-neighborhood" name="neighborhood" required maxLength={100} defaultValue={customerProfile.neighborhood} autoComplete="address-level3" className={inputClass} /></div>
                        <div><label htmlFor="sf-city" className={labelClass}>Cidade *</label><input id="sf-city" name="city" required maxLength={100} defaultValue={customerProfile.city} autoComplete="address-level2" className={inputClass} /></div>
                        <div><label htmlFor="sf-state" className={labelClass}>Estado (UF) *</label><input id="sf-state" name="state" required maxLength={2} defaultValue={customerProfile.state} autoComplete="address-level1" className={inputClass} /></div>
                      </div>
                    </div>
                  )}
                  <div className="sm:col-span-2">
                    <label htmlFor="sf-notes" className={labelClass}>Observações</label>
                    <textarea id="sf-notes" name="notes" rows={2} maxLength={500} className={inputClass} />
                  </div>
                  {liveMenu.onlineOrders && (
                    <div className="sm:col-span-2">
                      <label htmlFor="sf-coupon" className={labelClass}>Cupom de desconto (opcional)</label>
                      <input id="sf-coupon" name="coupon" maxLength={40} className={inputClass} />
                    </div>
                  )}
                  {error && <p role="alert" className="m-0 text-sm font-semibold text-destructive sm:col-span-2">{error}</p>}
                  <button
                    type="submit"
                    disabled={sending || outsideHours}
                    className="cursor-pointer rounded-lg border-0 px-5 py-3.5 text-base font-extrabold disabled:opacity-60 sm:col-span-2"
                    style={{ background: accent, color: onAccent }}
                  >
                    {sending ? "Enviando…" : liveMenu.onlineOrders ? "Enviar pedido" : "Enviar pedido pelo WhatsApp"}
                  </button>
                </form>
              </section>
            )}
          </>
        )}
      </main>

      {canOrder && count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-10 border-0 border-t border-solid border-border bg-card">
          <div className="mx-auto box-border grid max-w-5xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3">
            <p className="m-0 min-w-0 truncate text-sm"><b>{count} item(ns)</b> • {money(total)}</p>
            <a href="#pedido" className="shrink-0 rounded-lg px-4 py-2.5 text-sm font-bold no-underline" style={{ background: accent, color: onAccent }}>Ver pedido</a>
          </div>
        </div>
      )}

      {liveMenu.available && liveMenu.whatsappEnabled && !liveMenu.cart && store.whatsapp && (
        <div className="fixed inset-x-0 bottom-0 z-10 border-0 border-t border-solid border-border bg-card">
          <div className="mx-auto box-border max-w-5xl px-4 py-3 text-center">
            <a
              href={`https://wa.me/${store.whatsapp}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block rounded-lg px-5 py-2.5 text-sm font-bold no-underline"
              style={{ background: accent, color: onAccent }}
            >
              Falar com a loja no WhatsApp
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
