import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { claimFirstPlatformAdmin, getAdminSetupStatus, type AdminClaimResult } from "@/lib/admin-setup.functions";

const title = "Administrador Geral | VitrineHub";
const description = "Cadastro inicial do Administrador Geral INFORTEC do VitrineHub.";

export const Route = createFileRoute("/_authenticated/administrador-geral")({
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminSetupPage,
});

const REASONS: Record<Exclude<AdminClaimResult, { ok: true }>["reason"], string> = {
  unavailable: "O banco de dados ainda não está pronto para este cadastro.",
  not_configured: "O código de instalação INFORTEC ainda não foi definido.",
  wrong_code: "Código de instalação incorreto.",
  taken: "Já existe um Administrador Geral cadastrado.",
  no_email: "Esta conta não tem um e-mail confirmado.",
};

function AdminSetupPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fetchStatus = useServerFn(getAdminSetupStatus);
  const claim = useServerFn(claimFirstPlatformAdmin);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");

  const account = useQuery({
    queryKey: ["admin-setup", "account"],
    queryFn: async () => (await supabase.auth.getUser()).data.user?.email ?? "",
  });
  const status = useQuery({ queryKey: ["admin-setup", "status"], queryFn: () => fetchStatus(), retry: false });

  const submit = useMutation({
    mutationFn: (value: string) => claim({ data: { code: value } }),
    onSuccess: (result) => {
      if (result.ok) {
        // Full reload: the panel script reads the role once, when it starts.
        window.location.assign("/painel");
        return;
      }
      setError(REASONS[result.reason]);
      void queryClient.invalidateQueries({ queryKey: ["admin-setup", "status"] });
    },
    onError: () => setError("Não foi possível concluir o cadastro. Tente de novo."),
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError("");
    submit.mutate(code);
  };

  const signOut = async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    await navigate({ to: "/auth", replace: true });
  };

  const state = status.data?.state;

  return (
    <main className="box-border flex min-h-screen items-center justify-center bg-muted px-4 py-10 font-sans">
      <div className="box-border w-full max-w-md rounded-2xl border border-solid border-border bg-card p-8 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="grid size-11 place-items-center rounded-xl bg-primary text-lg font-extrabold text-primary-foreground">
            V
          </div>
          <div>
            <p className="m-0 text-lg font-bold text-foreground">VitrineHub</p>
            <p className="m-0 text-xs text-muted-foreground">Central INFORTEC</p>
          </div>
        </div>
        <h1 className="mt-8 mb-0 text-2xl font-bold tracking-tight text-foreground">Administrador Geral</h1>
        {account.data && (
          <p className="mt-2 mb-0 text-sm text-muted-foreground">
            Conta conectada: <b className="text-foreground">{account.data}</b>
          </p>
        )}

        {status.isPending && <p className="mt-6 mb-0 text-sm text-muted-foreground">Verificando…</p>}

        {status.isError && (
          <p role="alert" className="mt-6 mb-0 text-sm text-destructive">
            Não foi possível verificar a situação do cadastro. Recarregue a página.
          </p>
        )}

        {state === "unavailable" && (
          <p className="mt-6 mb-0 text-sm leading-relaxed text-muted-foreground">
            O cadastro do Administrador Geral depende do banco de dados da plataforma, que ainda não foi
            criado. Assim que ele for autorizado, o formulário aparece aqui.
          </p>
        )}

        {state === "admin" && (
          <>
            <p className="mt-6 mb-0 text-sm leading-relaxed text-muted-foreground">
              Esta conta já é o Administrador Geral INFORTEC, com acesso completo à plataforma.
            </p>
            <Button asChild size="lg" className="mt-6 w-full">
              <Link to="/painel">Abrir a Central INFORTEC</Link>
            </Button>
          </>
        )}

        {state === "taken" && (
          <p className="mt-6 mb-0 text-sm leading-relaxed text-muted-foreground">
            Já existe um Administrador Geral cadastrado e esta conta não tem esse acesso. O cadastro inicial
            só pode ser feito uma vez.
          </p>
        )}

        {status.data?.state === "open" && (
          <form className="mt-6 grid gap-4" onSubmit={onSubmit}>
            <p className="m-0 text-sm leading-relaxed text-muted-foreground">
              Ainda não existe um Administrador Geral. Informe o código de instalação INFORTEC para dar a
              esta conta o controle total da plataforma. Isso só pode ser feito uma vez.
            </p>
            {!status.data.codeConfigured && (
              <p role="alert" className="m-0 text-sm text-destructive">
                O código de instalação INFORTEC ainda não foi definido. Sem ele, ninguém pode se cadastrar.
              </p>
            )}
            <div className="grid gap-2">
              <Label htmlFor="setup-code">Código de instalação INFORTEC</Label>
              <Input
                id="setup-code"
                type="password"
                autoComplete="off"
                required
                maxLength={200}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>
            {error && (
              <p role="alert" className="m-0 text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" size="lg" disabled={submit.isPending || !status.data.codeConfigured}>
              {submit.isPending ? "Cadastrando…" : "Tornar esta conta o Administrador Geral"}
            </Button>
          </form>
        )}

        <div className="mt-6 flex items-center justify-between gap-3 text-sm">
          <Link to="/painel" className="text-muted-foreground underline">
            Voltar ao painel
          </Link>
          <Button type="button" variant="outline" size="sm" className="border-solid" onClick={() => void signOut()}>
            Sair
          </Button>
        </div>
      </div>
    </main>
  );
}
