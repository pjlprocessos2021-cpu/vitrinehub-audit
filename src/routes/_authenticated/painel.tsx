import { useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";

import { supabase as cloudClient } from "@/integrations/supabase/client";
import { asVh } from "@/vitrinehub/db-types";
import { bootCloud } from "@/vitrinehub/cloud";
import { PLANS, TRIAL_DAYS } from "@/vitrinehub/plans";
import { money } from "@/vitrinehub/public-types";
import { shellHtml } from "@/vitrinehub/shell";
import { OperatingHoursPanel } from "@/components/panel/OperatingHoursPanel";

// Typed with the reference schema until the generated types carry the tables.
const supabase = asVh(cloudClient);

const title = "VitrineHub | Central Administrativa";
const description =
  "Painel do VitrineHub: pedidos, cardápio, estoque, entregas, clientes, planos e cobranças dos estabelecimentos.";

export const Route = createFileRoute("/_authenticated/painel")({
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { name: "robots", content: "noindex" },
      { name: "theme-color", content: "#101827" },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [{ rel: "stylesheet", href: "/vitrinehub/app.css" }],
  }),
  component: Painel,
});

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "onboarding" }
  | { kind: "ready" };

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Não foi possível carregar o painel."));
    document.body.appendChild(script);
  });
}

// The panel is the original V15 prototype: static frame below, logic in public/vitrinehub/app.js,
// data loaded from and saved to Lovable Cloud by src/vitrinehub/cloud.ts.
function Painel() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  useEffect(() => {
    // The prototype script can run only once per page load.
    if (window.__vitrineHubLoaded) {
      window.location.reload();
      return;
    }
    let cancelled = false;
    const signOut = () => {
      void (async () => {
        await queryClient.cancelQueries();
        queryClient.clear();
        await supabase.auth.signOut();
        await navigate({ to: "/auth", replace: true });
      })();
    };
    bootCloud(signOut)
      .then((cloud) => {
        if (cancelled) return;
        window.__vhCloud = cloud;
        const stores = cloud.load()["stores"];
        // The Administrador Geral opens the Central even before any establishment exists.
        const hasStores = Array.isArray(stores) && stores.length > 0;
        setState({ kind: hasStores || cloud.ctx.isPlatformAdmin ? "ready" : "onboarding" });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error(error);
        setState({ kind: "error", message: error instanceof Error ? error.message : "Erro ao carregar." });
      });
    return () => {
      cancelled = true;
    };
  }, [navigate, queryClient]);

  useEffect(() => {
    if (state.kind !== "ready" || window.__vitrineHubLoaded) return;
    window.__vitrineHubLoaded = true;
    loadScript("/vitrinehub/app.js")
      .then(() => loadScript("/vitrinehub/cloud.js"))
      .catch((error: unknown) => {
        console.error(error);
        setState({ kind: "error", message: "Não foi possível carregar o painel." });
      });
  }, [state.kind]);

  if (state.kind === "ready") {
    return (
      <>
        <div
          style={{ display: "contents" }}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: shellHtml }}
        />
        <OperatingHoursPanel />
      </>
    );
  }

  return (
    <main style={{ maxWidth: 560, margin: "64px auto", padding: "0 18px" }}>
      <div className="brand" style={{ marginBottom: 18, color: "var(--text)" }}>
        <div className="brand-mark">V</div>
        <div>
          <b>VitrineHub</b>
          <small style={{ display: "block", color: "var(--muted)" }}>Central Administrativa</small>
        </div>
      </div>
      {state.kind === "loading" && <div className="card panel">Carregando seus dados…</div>}
      {state.kind === "error" && (
        <div className="card panel">
          <h2 style={{ marginTop: 0 }}>Não foi possível abrir o painel</h2>
          <p className="muted">{state.message}</p>
          <button className="btn btn-primary" type="button" onClick={() => window.location.reload()}>
            Tentar de novo
          </button>
          <p className="muted" style={{ marginBottom: 0 }}>
            É da INFORTEC? <Link to="/administrador-geral">Cadastro do Administrador Geral</Link>
          </p>
        </div>
      )}
      {state.kind === "onboarding" && <Onboarding />}
    </main>
  );
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

// First access: the account has no establishment yet.
function Onboarding() {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [whatsapp, setWhatsapp] = useState("");
  const [plan, setPlan] = useState<string>("Administrativo");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const navigate = useNavigate();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    const result = await supabase.rpc("create_establishment", {
      _id: crypto.randomUUID(),
      _name: name.trim(),
      _slug: slugify(slug),
      _profile: {
        category: "Restaurante",
        whatsapp: whatsapp.replace(/\D/g, ""),
        logo: "🏪",
        color: "#f5c400",
        signupOrigin: "Cadastro próprio",
      },
      _plan: plan,
    });
    if (result.error) {
      setError(result.error.message);
      setSaving(false);
      return;
    }
    window.location.reload();
  };

  return (
    <div className="card panel">
      <h2 style={{ marginTop: 0 }}>Cadastre seu estabelecimento</h2>
      <p className="muted">
        Você começa com {TRIAL_DAYS} dias de teste grátis. Não pedimos cartão; depois do teste o
        pagamento é por Pix.
      </p>
      <form className="form-grid" onSubmit={submit}>
        <div className="field full">
          <label htmlFor="ob-name">Nome do estabelecimento *</label>
          <input
            id="ob-name"
            required
            maxLength={120}
            value={name}
            placeholder="Ex.: Pizzaria Central"
            onChange={(e) => {
              setName(e.target.value);
              if (!slugTouched) setSlug(slugify(e.target.value));
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="ob-slug">Endereço do cardápio *</label>
          <input
            id="ob-slug"
            required
            maxLength={60}
            value={slug}
            placeholder="pizzaria-central"
            onChange={(e) => {
              setSlugTouched(true);
              setSlug(e.target.value);
            }}
          />
          <small className="muted">/loja/{slugify(slug) || "sua-loja"}</small>
        </div>
        <div className="field">
          <label htmlFor="ob-whats">WhatsApp da loja</label>
          <input
            id="ob-whats"
            value={whatsapp}
            placeholder="5579999999999"
            onChange={(e) => setWhatsapp(e.target.value)}
          />
        </div>
        <div className="field full">
          <label htmlFor="ob-plan">Plano</label>
          <select id="ob-plan" value={plan} onChange={(e) => setPlan(e.target.value)}>
            {PLANS.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name} — {money(p.price)}/mês
              </option>
            ))}
          </select>
          <small className="muted">{PLANS.find((p) => p.name === plan)?.features}</small>
        </div>
        {error && (
          <div className="notice field full" role="alert">
            {error}
          </div>
        )}
        <div className="form-actions field full">
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              void supabase.auth.signOut().then(() => navigate({ to: "/auth", replace: true }));
            }}
          >
            Sair
          </button>
          <button className="btn btn-primary" disabled={saving}>
            {saving ? "Cadastrando…" : "Começar teste grátis"}
          </button>
        </div>
      </form>
      <p className="muted" style={{ marginBottom: 0 }}>
        É da INFORTEC? <Link to="/administrador-geral">Cadastro do Administrador Geral</Link>
      </p>
    </div>
  );
}
