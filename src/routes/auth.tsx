import { LovableMark } from "@lovable.dev/cloud-auth-js/react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { lovable } from "@/integrations/lovable";
import { supabase } from "@/integrations/supabase/client";

const title = "Entrar | VitrineHub";
const description = "Entre no painel do VitrineHub para gerenciar o cardápio, os pedidos e a sua loja.";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

function GoogleLogo() {
  return (
    <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" style={{ width: 18, height: 18 }}>
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

function AuthPage() {
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void supabase.auth.getSession().then(({ data }) => {
      if (!cancelled && data.session) void navigate({ to: "/painel", replace: true });
    });
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  const signIn = async (provider: "google" | "lovable") => {
    setBusy(true);
    setError("");
    const result = await lovable.auth.signInWithOAuth(provider, {
      redirect_uri: `${window.location.origin}/auth`,
    });
    if ("redirected" in result && result.redirected) return;
    if (result.error) {
      setError("Não foi possível entrar. Tente de novo.");
      setBusy(false);
      return;
    }
    await navigate({ to: "/painel", replace: true });
  };

  return (
    <main className="box-border flex min-h-screen items-center justify-center bg-muted px-4 py-10 font-sans">
      <div className="box-border w-full max-w-sm rounded-2xl border border-solid border-border bg-card p-8 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="grid size-11 place-items-center rounded-xl bg-primary text-lg font-extrabold text-primary-foreground">
            V
          </div>
          <div>
            <p className="m-0 text-lg font-bold text-foreground">VitrineHub</p>
            <p className="m-0 text-xs text-muted-foreground">Central Administrativa</p>
          </div>
        </div>
        <h1 className="mt-8 mb-0 text-2xl font-bold tracking-tight text-foreground">Entrar no painel</h1>
        <p className="mt-2 mb-0 text-sm leading-relaxed text-muted-foreground">
          Use a conta do e-mail cadastrado na sua loja. Quem ainda não tem loja cadastra uma no primeiro
          acesso, com 14 dias de teste grátis.
        </p>
        <div className="mt-6 grid gap-3">
          <Button
            type="button"
            variant="outline"
            size="lg"
            disabled={busy}
            onClick={() => void signIn("google")}
            className="w-full gap-[10px] border-solid border-[#747775] bg-white px-3 text-sm font-medium text-[#1F1F1F] hover:bg-[#f7f8f8] hover:text-[#1F1F1F]"
          >
            <GoogleLogo />
            Continuar com o Google
          </Button>
          <Button
            type="button"
            variant="outline"
            size="lg"
            disabled={busy}
            onClick={() => void signIn("lovable")}
            className="w-full gap-[10px] border-solid px-3 text-sm font-medium text-foreground"
          >
            <LovableMark className="size-[18px]" />
            Continuar com Lovable
          </Button>
        </div>
        {error && (
          <p role="alert" className="mt-4 mb-0 text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
    </main>
  );
}
