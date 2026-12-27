import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { supabase } from "@/integrations/supabase/client";

export type CustomerProfile = {
  fullName: string;
  phone: string;
  postalCode: string;
  street: string;
  number: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
};

const emptyProfile: CustomerProfile = {
  fullName: "", phone: "", postalCode: "", street: "", number: "",
  complement: "", neighborhood: "", city: "", state: "",
};
const inputClass = "box-border w-full rounded-lg border border-solid border-border bg-background px-3 py-2.5 text-sm text-foreground outline-hidden focus:border-foreground";
const labelClass = "mb-1.5 block text-xs font-semibold text-muted-foreground";
type Mode = "login" | "register" | "forgot" | "reset";
type Props = { storeName: string; slug: string; onAuthenticated: (profile: CustomerProfile) => void };

function profileFromMetadata(value: unknown): CustomerProfile {
  const data = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const pick = (key: string) => typeof data[key] === "string" ? data[key] as string : "";
  return {
    fullName: pick("full_name"), phone: pick("phone"), postalCode: pick("postal_code"),
    street: pick("street"), number: pick("number"), complement: pick("complement"),
    neighborhood: pick("neighborhood"), city: pick("city"), state: pick("state"),
  };
}

const AUTH_ERRORS: Record<string, string> = {
  invalid_credentials: "E-mail ou senha incorretos.",
  email_not_confirmed: "Confirme seu e-mail pelo link que enviamos antes de entrar.",
  user_already_exists: "Já existe uma conta com esse e-mail. Use Entrar.",
  weak_password: "Essa senha é fraca. Escolha uma senha mais difícil.",
  same_password: "A nova senha precisa ser diferente da atual.",
  over_email_send_rate_limit: "Muitos e-mails enviados agora. Aguarde alguns minutos e tente novamente.",
  over_request_rate_limit: "Muitas tentativas. Aguarde alguns minutos e tente novamente.",
};

// Sign-in service errors arrive in English; the screen's own messages are already in Portuguese.
function errorText(cause: unknown): string {
  const code = cause && typeof cause === "object" && "code" in cause ? String(cause.code) : "";
  const translated = AUTH_ERRORS[code];
  if (translated) return translated;
  if (cause instanceof Error && !("status" in cause)) return cause.message;
  return "Não foi possível concluir. Tente novamente.";
}

export function CustomerAccount({ storeName, slug, onAuthenticated }: Props) {
  const callback = useRef(onAuthenticated);
  callback.current = onAuthenticated;
  const [mode, setMode] = useState<Mode>(() => typeof window !== "undefined" && window.location.hash.includes("type=recovery") ? "reset" : "login");
  const [profile, setProfile] = useState<CustomerProfile>(emptyProfile);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const loadProfile = useCallback(async (user: { user_metadata?: Record<string, unknown> }) => {
    callback.current(profileFromMetadata(user.user_metadata));
  }, []);

  useEffect(() => {
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (active && data.session) void loadProfile(data.session.user);
    });
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") setMode("reset");
      if (event === "SIGNED_IN" && session) {
        window.setTimeout(() => { if (active) void loadProfile(session.user); }, 0);
      }
    });
    return () => { active = false; data.subscription.unsubscribe(); };
  }, [loadProfile]);

  const updateProfile = (key: keyof CustomerProfile, value: string) =>
    setProfile((current) => ({ ...current, [key]: value }));

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    setBusy(true);
    try {
      if (mode === "forgot") {
        const result = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/loja/${encodeURIComponent(slug)}`,
        });
        if (result.error) throw result.error;
        setMessage("Se houver uma conta para esse e-mail, enviaremos um link seguro para redefinir a senha.");
        return;
      }
      if (mode === "reset") {
        if (password.length < 8) throw new Error("A senha deve ter pelo menos 8 caracteres.");
        if (password !== confirmPassword) throw new Error("As senhas não conferem.");
        const result = await supabase.auth.updateUser({ password });
        if (result.error) throw result.error;
        setPassword(""); setConfirmPassword("");
        setMessage("Senha atualizada. Você já pode continuar seu pedido.");
        if (result.data.user) await loadProfile(result.data.user);
        return;
      }
      if (mode === "register") {
        if (password.length < 8) throw new Error("A senha deve ter pelo menos 8 caracteres.");
        if (password !== confirmPassword) throw new Error("As senhas não conferem.");
        if (profile.fullName.trim().length < 2) throw new Error("Informe seu nome completo.");
        if (profile.phone.replace(/\D/g, "").length < 8) throw new Error("Informe um telefone válido.");
        const result = await supabase.auth.signUp({
          email: email.trim(), password,
          options: {
            emailRedirectTo: `${window.location.origin}/loja/${encodeURIComponent(slug)}`,
            data: {
              full_name: profile.fullName.trim(), phone: profile.phone.trim(),
              postal_code: profile.postalCode.trim(), street: profile.street.trim(),
              number: profile.number.trim(), complement: profile.complement.trim(),
              neighborhood: profile.neighborhood.trim(), city: profile.city.trim(), state: profile.state.trim(),
            },
          },
        });
        if (result.error) throw result.error;
        if (result.data.session && result.data.user) {
          callback.current(profile);
        } else {
          setMessage("Cadastro iniciado! Confira seu e-mail e confirme o endereço para ativar sua conta. Depois, volte ao cardápio e entre para continuar.");
        }
        return;
      }
      const result = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (result.error) throw result.error;
      if (result.data.user) await loadProfile(result.data.user);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  const field = (key: keyof CustomerProfile, label: string, required = false, autoComplete?: string) => (
    <div>
      <label htmlFor={`customer-${key}`} className={labelClass}>{label}{required ? " *" : ""}</label>
      <input id={`customer-${key}`} className={inputClass} value={profile[key]}
        onChange={(event) => updateProfile(key, event.target.value)} required={required}
        maxLength={key === "street" || key === "complement" ? 120 : 100} autoComplete={autoComplete} />
    </div>
  );

  return (
    <section className="mt-8 rounded-2xl border border-solid border-border bg-card p-5 sm:p-6">
      <h2 className="m-0 text-xl font-extrabold">Continue seu pedido</h2>
      <p className="mt-2 mb-4 text-sm text-muted-foreground">
        Entre ou crie uma conta VitrineHub para concluir seu pedido em {storeName}. A mesma conta funciona em outras lojas.
      </p>
      {mode !== "reset" && <div className="mb-4 flex flex-wrap gap-2">
        {(["login", "register", "forgot"] as const).map((item) => (
          <button key={item} type="button" onClick={() => { setMode(item); setError(""); setMessage(""); }}
            className={`rounded-lg border px-4 py-2 text-sm font-semibold ${mode === item ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-foreground"}`}>
            {item === "login" ? "Entrar" : item === "register" ? "Criar conta" : "Esqueci a senha"}
          </button>
        ))}
      </div>}
      <form onSubmit={(event) => void submit(event)} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {mode === "register" && <>
          <div className="sm:col-span-2">{field("fullName", "Nome completo", true, "name")}</div>
          {field("phone", "Telefone / WhatsApp", true, "tel")}
          {field("postalCode", "CEP", true, "postal-code")}
          <div className="sm:col-span-2">{field("street", "Rua / Avenida", true, "street-address")}</div>
          {field("number", "Número", true)}
          {field("complement", "Complemento")}
          {field("neighborhood", "Bairro", true, "address-level3")}
          {field("city", "Cidade", true, "address-level2")}
          {field("state", "Estado (UF)", true, "address-level1")}
        </>}
        {mode !== "reset" && <div className={mode === "forgot" ? "sm:col-span-2" : ""}>
          <label htmlFor="customer-email" className={labelClass}>E-mail *</label>
          <input id="customer-email" type="email" required autoComplete="email" className={inputClass}
            value={email} onChange={(event) => setEmail(event.target.value)} />
        </div>}
        {mode !== "forgot" && <div>
          <label htmlFor="customer-password" className={labelClass}>{mode === "reset" ? "Nova senha *" : "Senha *"}</label>
          <input id="customer-password" type="password" required minLength={8}
            autoComplete={mode === "login" ? "current-password" : "new-password"} className={inputClass}
            value={password} onChange={(event) => setPassword(event.target.value)} />
        </div>}
        {(mode === "register" || mode === "reset") && <div>
          <label htmlFor="customer-confirm-password" className={labelClass}>Confirmar senha *</label>
          <input id="customer-confirm-password" type="password" required minLength={8} autoComplete="new-password"
            className={inputClass} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
        </div>}
        {error && <p role="alert" className="m-0 text-sm font-semibold text-destructive sm:col-span-2">{error}</p>}
        {message && <p role="status" className="m-0 text-sm text-muted-foreground sm:col-span-2">{message}</p>}
        <div className="sm:col-span-2">
          <button type="submit" disabled={busy} className="w-full cursor-pointer rounded-lg border-0 bg-primary px-4 py-3 text-sm font-bold text-primary-foreground disabled:opacity-60">
            {busy ? "Aguarde..." : mode === "login" ? "Entrar e continuar" : mode === "register" ? "Criar conta e continuar" : mode === "forgot" ? "Enviar link de recuperação" : "Salvar nova senha"}
          </button>
        </div>
        {mode === "reset" && <button type="button" onClick={() => { setMode("login"); setError(""); setMessage(""); }}
          className="sm:col-span-2 text-sm font-semibold text-foreground underline">Voltar para entrar</button>}
      </form>
      <p className="mt-4 mb-0 text-xs text-muted-foreground">Seus dados são usados para identificar seu pedido e facilitar as próximas compras. Nunca armazenamos sua senha no VitrineHub.</p>
    </section>
  );
}
