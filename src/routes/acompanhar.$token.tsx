import { createFileRoute, notFound, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { useEffect } from "react";

import { getTracking } from "@/lib/public.functions";
import { money } from "@/vitrinehub/public-types";
import { prepareWhatsAppMessage } from "@/vitrinehub/whatsapp";

export const Route = createFileRoute("/acompanhar/$token")({
  loader: async ({ params }) => {
    if (params.token.length < 16 || params.token.length > 80) throw notFound();
    const { order, failed } = await getTracking({ data: { token: params.token } });
    if (failed) throw new Error("Acompanhamento indisponível");
    if (!order) throw notFound();
    return order;
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: loaderData ? `Pedido ${loaderData.code} | ${loaderData.store.name}` : "Acompanhar pedido | VitrineHub" },
      { name: "description", content: "Acompanhe o andamento do seu pedido em tempo real." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Acompanhar pedido" },
      { property: "og:description", content: "Acompanhe o andamento do seu pedido." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TrackingPage,
  notFoundComponent: TrackingNotFound,
  errorComponent: TrackingError,
});

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-muted px-4 py-8 font-sans text-foreground">
      <div className="mx-auto max-w-xl">{children}</div>
    </main>
  );
}

const card = "box-border rounded-2xl border border-solid border-border bg-card p-5 sm:p-6";

function TrackingPage() {
  const order = Route.useLoaderData();
  const router = useRouter();

  // The store changes the status in its panel; fetch it again while the page is open.
  useEffect(() => {
    const timer = setInterval(() => void router.invalidate(), 20000);
    return () => clearInterval(timer);
  }, [router]);

  const steps = ["Novo", "Aceito", "Em preparo", "Pronto", ...(order.type === "Entrega" ? ["Saiu para entrega"] : []), "Concluído"];
  const current = steps.indexOf(order.status);
  const cancelled = order.status === "Cancelado";
  let contactUrl = "";
  if (order.store.whatsapp) {
    try {
      contactUrl = prepareWhatsAppMessage({
        phone: order.store.whatsapp,
        templateId: "order_status_update",
        variables: {
          nome_cliente: order.customer || "Cliente",
          nome_loja: order.store.name,
          numero_pedido: order.code,
          status_pedido: order.status,
          valor_total: money(order.total),
          forma_pagamento: order.payment,
        },
      }).url;
    } catch {
      contactUrl = "";
    }
  }

  return (
    <Shell>
      <div className="mb-5 flex items-center gap-3">
        {order.store.logoUrl ? (
          <img src={order.store.logoUrl} alt="" width={44} height={44} className="size-11 rounded-xl object-cover" />
        ) : (
          <div
            className="grid size-11 place-items-center rounded-xl text-lg font-extrabold text-white"
            style={{ background: order.store.color }}
          >
            {order.store.logo || "V"}
          </div>
        )}
        <div>
          <p className="m-0 text-lg font-bold">{order.store.name}</p>
          <p className="m-0 text-xs text-muted-foreground">Acompanhamento do pedido</p>
        </div>
      </div>

      <section className={card}>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
          <div className="min-w-0">
            <p className="m-0 text-xs text-muted-foreground">PEDIDO</p>
            <h1 className="m-0 mt-1 text-3xl font-extrabold tracking-tight">{order.code}</h1>
            <p className="m-0 mt-1 text-sm text-muted-foreground">
              {[order.customer, order.type].filter(Boolean).join(" · ")}
            </p>
          </div>
          <span
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold ${cancelled ? "bg-destructive text-destructive-foreground" : "bg-primary text-primary-foreground"}`}
          >
            {cancelled ? "Pedido cancelado" : order.status}
          </span>
        </div>

        {cancelled ? (
          <p className="mt-5 mb-0 text-sm">
            Este pedido foi cancelado. Em caso de dúvidas, entre em contato com o estabelecimento.
          </p>
        ) : (
          <ol className="m-0 mt-5 list-none p-0">
            {steps.map((step, index) => {
              const done = current >= index;
              const now = current === index;
              return (
                <li key={step} className="flex items-start gap-3 border-0 border-t border-solid border-border py-3">
                  <span
                    className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold ${done ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}
                  >
                    {done ? "✓" : index + 1}
                  </span>
                  <span className="min-w-0">
                    <b className="block text-sm">{step}</b>
                    <small className="text-xs text-muted-foreground">
                      {now ? "Etapa atual do seu pedido" : done ? "Etapa concluída" : "Aguardando etapa anterior"}
                    </small>
                  </span>
                </li>
              );
            })}
          </ol>
        )}
        {order.type === "Entrega" && order.driverName && (
          <p className="mt-3 mb-0 rounded-xl bg-muted p-3 text-sm">
            <b>Entregador responsável:</b> {order.driverName}
          </p>
        )}
        <p className="mt-4 mb-0 text-xs text-muted-foreground">
          Esta página se atualiza sozinha quando a loja muda o status do pedido.
        </p>
      </section>

      <section className={`${card} mt-4`}>
        <h2 className="m-0 text-base font-bold">Resumo do pedido</h2>
        <ul className="m-0 mt-3 list-none p-0 text-sm">
          {order.items.map((item, index) => (
            <li key={`${item.name}-${index}`} className="flex justify-between gap-3 py-1.5">
              <span className="min-w-0">
                {item.qty}x {item.name}
              </span>
              <b className="shrink-0">{money(item.qty * item.price)}</b>
            </li>
          ))}
          <li className="mt-2 flex justify-between gap-3 border-0 border-t border-solid border-border pt-3 text-base font-extrabold">
            <span>Total</span>
            <span>{money(order.total)}</span>
          </li>
        </ul>
        {order.payment && <p className="mt-3 mb-0 text-xs text-muted-foreground">Pagamento: {order.payment}</p>}
        {contactUrl && (
          <a
            href={contactUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 inline-block text-sm font-semibold text-foreground underline"
          >
            Falar com a loja no WhatsApp
          </a>
        )}
      </section>
    </Shell>
  );
}

function TrackingNotFound() {
  return (
    <Shell>
      <section className={`${card} text-center`}>
        <h1 className="m-0 text-xl font-extrabold">Pedido não encontrado</h1>
        <p className="mt-2 mb-0 text-sm text-muted-foreground">
          Confira se o link de acompanhamento está correto.
        </p>
      </section>
    </Shell>
  );
}

function TrackingError({ reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <Shell>
      <section className={`${card} text-center`}>
        <h1 className="m-0 text-xl font-extrabold">Não foi possível carregar o pedido</h1>
        <button
          type="button"
          onClick={() => {
            void router.invalidate();
            reset();
          }}
          className="mt-4 cursor-pointer rounded-lg border-0 bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground"
        >
          Tentar de novo
        </button>
      </section>
    </Shell>
  );
}
