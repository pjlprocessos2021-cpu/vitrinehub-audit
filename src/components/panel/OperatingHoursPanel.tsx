import { useEffect, useMemo, useState } from "react";

import { supabase as cloudClient } from "@/integrations/supabase/client";
import { asVh } from "@/vitrinehub/db-types";
import {
  DEFAULT_OPERATING_TIMEZONE,
  OPERATING_DAYS,
  parseOperatingHours,
  type OperatingDayKey,
  type OperatingHours,
} from "@/vitrinehub/operating-hours";

// Typed with the reference schema until the generated types carry the tables.
const supabase = asVh(cloudClient);

type StoreSettings = Record<string, unknown>;
type PanelCloud = NonNullable<Window["__vhCloud"]>;

function emptySchedule(): OperatingHours {
  return {
    timezone: DEFAULT_OPERATING_TIMEZONE,
    days: {
      sun: { closed: true, periods: [] },
      mon: { closed: true, periods: [] },
      tue: { closed: true, periods: [] },
      wed: { closed: true, periods: [] },
      thu: { closed: true, periods: [] },
      fri: { closed: true, periods: [] },
      sat: { closed: true, periods: [] },
    },
  };
}

export function OperatingHoursPanel() {
  const [storeId, setStoreId] = useState("");
  const [draft, setDraft] = useState<OperatingHours>(emptySchedule);
  const [hasSavedSchedule, setHasSavedSchedule] = useState(false);
  const [opened, setOpened] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const readStore = () => {
      const select = document.getElementById("activeStore");
      if (select instanceof HTMLSelectElement && select.value) { setStoreId(select.value); return; }
      const accessibleStores = Object.keys(window.__vhCloud?.ctx.stores ?? {});
      if (accessibleStores.length === 1) setStoreId(accessibleStores[0] ?? "");
    };
    readStore();
    document.addEventListener("change", readStore);
    const observer = new MutationObserver(readStore);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      document.removeEventListener("change", readStore);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    const button = document.getElementById("operatingHoursNav");
    if (!(button instanceof HTMLButtonElement)) return;
    const openHours = () => setOpened(true);
    button.addEventListener("click", openHours);
    return () => button.removeEventListener("click", openHours);
  }, []);

  const cloud = window.__vhCloud as PanelCloud | undefined;
  const access = cloud?.ctx.stores[storeId];
  const canManage = !!access && access.active &&
    (access.role === "Administrador da loja" || access.role === "Gerente");
  const storeName = useMemo(() => {
    const stores = cloud?.load()["stores"];
    return Array.isArray(stores)
      ? String((stores.find((store) => store && typeof store === "object" && "id" in store && store.id === storeId) as { name?: string } | undefined)?.name ?? "Estabelecimento")
      : "Estabelecimento";
  }, [cloud, storeId, version]);

  useEffect(() => {
    if (!storeId || !cloud) return;
    const all = cloud.load()["storeSettings"];
    const settings = all && typeof all === "object" ? (all as Record<string, StoreSettings>)[storeId] : undefined;
    const saved = settings && typeof settings === "object" ? parseOperatingHours(settings["operatingHours"]) : null;
    setDraft(saved ?? emptySchedule());
    setHasSavedSchedule(!!saved);
    setMessage("");
  }, [cloud, storeId, version]);

  const updateDay = (key: OperatingDayKey, update: (day: OperatingHours["days"][OperatingDayKey]) => OperatingHours["days"][OperatingDayKey]) => {
    setDraft((current) => ({ ...current, days: { ...current.days, [key]: update(current.days[key]) } }));
  };

  const save = async () => {
    if (!storeId || !cloud || !canManage) {
      setMessage("Seu perfil não tem permissão para alterar os horários desta loja.");
      return;
    }
    const valid = parseOperatingHours(draft);
    if (!valid) {
      setMessage("Configure ao menos um período em cada dia que não estiver marcado como fechado.");
      return;
    }
    setSaving(true);
    setMessage("");
    const current = cloud.load()["storeSettings"] as Record<string, StoreSettings>;
    const next = { ...(current[storeId] ?? {}), operatingHours: valid };
    const result = await supabase
      .from("establishment_data")
      .update({ data: next, updated_at: new Date().toISOString() })
      .eq("establishment_id", storeId)
      .eq("collection", "storeSettings")
      .select("collection");
    setSaving(false);
    if (result.error || !result.data?.length) {
      setMessage(result.error?.message ?? "Não foi possível salvar. Verifique sua permissão e tente novamente.");
      return;
    }
    current[storeId] = next;
    cloud.save(cloud.load());
    setHasSavedSchedule(true);
    setMessage("Horários salvos com sucesso.");
  };

  if (!cloud) return null;

  return (
    <>
      {opened && (
        <div role="dialog" aria-modal="true" aria-label="Horário de funcionamento" style={{ position: "fixed", inset: 0, zIndex: 40, background: "#101827aa", display: "grid", placeItems: "center", padding: 16 }}>
          <section style={{ width: "min(760px, 100%)", maxHeight: "90vh", overflow: "auto", background: "white", color: "#182235", borderRadius: 16, padding: 22, boxSizing: "border-box" }}>
            <header style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "start" }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 21 }}>HORÁRIO DE FUNCIONAMENTO</h2>
                <p style={{ margin: "6px 0 0", color: "#64748b", fontSize: 13 }}>{storeId ? storeName + " · Fuso horário: " + draft.timezone : "Selecione um estabelecimento para configurar seus horários."}</p>
              </div>
              <button type="button" onClick={() => setOpened(false)} aria-label="Fechar" style={{ border: 0, background: "transparent", fontSize: 24, cursor: "pointer" }}>×</button>
            </header>
            <p style={{ fontSize: 13, color: "#64748b" }}>
              {hasSavedSchedule ? "Edite os períodos cadastrados. Os horários ficam vinculados somente a este estabelecimento." : "Nenhum horário foi salvo ainda. Cadastre os períodos e salve para ativar o controle no cardápio."}
            </p>
            <div style={{ display: "grid", gap: 12 }}>
              {OPERATING_DAYS.map(({ key, label }) => {
                const day = draft.days[key];
                return (
                  <article key={key} style={{ border: "1px solid #dbe2ea", borderRadius: 12, padding: 13 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                      <strong>{label}</strong>
                      <label style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 13 }}>
                        <input type="checkbox" checked={day.closed} onChange={(event) => updateDay(key, (old) => ({ ...old, closed: event.target.checked, periods: event.target.checked ? [] : old.periods.length ? old.periods : [{ open: "09:00", close: "18:00" }] }))} />
                        Fechado
                      </label>
                    </div>
                    {!day.closed && (
                      <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
                        {day.periods.map((period, index) => (
                          <div key={index} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                            <label style={{ fontSize: 12 }}>Abertura <input aria-label={label + " abertura " + (index + 1)} type="time" value={period.open} onChange={(event) => updateDay(key, (old) => ({ ...old, periods: old.periods.map((item, i) => i === index ? { ...item, open: event.target.value } : item) }))} /></label>
                            <label style={{ fontSize: 12 }}>Fechamento <input aria-label={label + " fechamento " + (index + 1)} type="time" value={period.close} onChange={(event) => updateDay(key, (old) => ({ ...old, periods: old.periods.map((item, i) => i === index ? { ...item, close: event.target.value } : item) }))} /></label>
                            <button type="button" onClick={() => updateDay(key, (old) => ({ ...old, periods: old.periods.filter((_, i) => i !== index) }))} style={{ border: 0, background: "#fee2e2", color: "#991b1b", borderRadius: 7, padding: "7px 10px", cursor: "pointer" }}>Remover</button>
                          </div>
                        ))}
                        <button type="button" onClick={() => updateDay(key, (old) => ({ ...old, periods: [...old.periods, { open: "18:00", close: "23:00" }] }))} style={{ justifySelf: "start", border: "1px solid #cbd5e1", background: "#f8fafc", borderRadius: 8, padding: "7px 10px", cursor: "pointer" }}>+ Adicionar período</button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
            {message && <p role="status" style={{ margin: "14px 0 0", color: message.includes("sucesso") ? "#166534" : "#b91c1c", fontSize: 13 }}>{message}</p>}
            {!storeId && <p role="status" style={{ color: "#b91c1c", fontSize: 13 }}>Não foi possível identificar a loja ativa. Selecione uma loja no topo do painel e abra esta seção novamente.</p>}
            <footer style={{ display: "flex", justifyContent: "end", gap: 10, marginTop: 18 }}>
              <button type="button" onClick={() => setOpened(false)} style={{ border: "1px solid #cbd5e1", borderRadius: 8, background: "white", padding: "10px 15px", cursor: "pointer" }}>Cancelar</button>
              <button type="button" disabled={saving || !canManage} onClick={() => void save()} style={{ border: 0, borderRadius: 8, background: "#263c7a", color: "white", padding: "10px 16px", fontWeight: 700, opacity: saving || !canManage ? 0.6 : 1, cursor: "pointer" }}>{saving ? "Salvando…" : "Salvar horários"}</button>
            </footer>
            {!canManage && <p style={{ color: "#b91c1c", fontSize: 12 }}>Somente o administrador ou gerente autorizado desta loja pode alterar os horários.</p>}
          </section>
        </div>
      )}
    </>
  );
}
