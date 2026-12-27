export const DEFAULT_OPERATING_TIMEZONE = "America/Sao_Paulo";
export const CLOSED_ORDER_MESSAGE =
  "No momento, estamos fora do nosso horário de funcionamento. Confira nossos horários e volte durante o período de atendimento. Agradecemos a compreensão!";

export type OperatingPeriod = { open: string; close: string };
export type OperatingDay = { closed: boolean; periods: OperatingPeriod[] };
export type OperatingDayKey = "sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat";
export type OperatingHours = {
  timezone: string;
  days: Record<OperatingDayKey, OperatingDay>;
};

export const OPERATING_DAYS: { key: OperatingDayKey; label: string }[] = [
  { key: "mon", label: "Segunda-feira" },
  { key: "tue", label: "Terça-feira" },
  { key: "wed", label: "Quarta-feira" },
  { key: "thu", label: "Quinta-feira" },
  { key: "fri", label: "Sexta-feira" },
  { key: "sat", label: "Sábado" },
  { key: "sun", label: "Domingo" },
];

const DAY_KEYS: OperatingDayKey[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function parseOperatingHours(value: unknown): OperatingHours | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const rawDays = raw["days"];
  if (!rawDays || typeof rawDays !== "object" || Array.isArray(rawDays)) return null;
  const days = {} as OperatingHours["days"];
  for (const key of DAY_KEYS) {
    const day = (rawDays as Record<string, unknown>)[key];
    if (!day || typeof day !== "object" || Array.isArray(day)) return null;
    const item = day as Record<string, unknown>;
    if (typeof item["closed"] !== "boolean" || !Array.isArray(item["periods"])) return null;
    const periods: OperatingPeriod[] = [];
    for (const period of item["periods"]) {
      if (!period || typeof period !== "object" || Array.isArray(period)) return null;
      const p = period as Record<string, unknown>;
      if (typeof p["open"] !== "string" || typeof p["close"] !== "string" ||
          !TIME_PATTERN.test(p["open"]) || !TIME_PATTERN.test(p["close"]) || p["open"] === p["close"]) return null;
      periods.push({ open: p["open"], close: p["close"] });
    }
    if (!item["closed"] && periods.length === 0) return null;
    days[key] = { closed: item["closed"], periods };
  }
  const timezone = typeof raw["timezone"] === "string" && raw["timezone"] ? raw["timezone"] : DEFAULT_OPERATING_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(new Date());
  } catch {
    return null;
  }
  return { timezone, days };
}

function localParts(date: Date, timezone: string): { day: OperatingDayKey | null; minute: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const weekday = get("weekday").toLowerCase().slice(0, 3);
  return {
    day: DAY_KEYS.find((key) => key === weekday) ?? null,
    minute: Number(get("hour")) * 60 + Number(get("minute")),
  };
}

function minutes(time: string): number {
  const [hour = 0, minute = 0] = time.split(":").map(Number);
  return hour * 60 + minute;
}

export function isStoreOpen(hours: OperatingHours | null | undefined, at: Date = new Date()): boolean | null {
  if (!hours) return null;
  if (!Number.isFinite(at.getTime())) return false;
  const current = localParts(at, hours.timezone);
  if (!current.day) return false;
  const currentDay = hours.days[current.day];
  if (!currentDay.closed && currentDay.periods.some((period) => {
    const start = minutes(period.open);
    const end = minutes(period.close);
    // A period that ends after midnight stays open from its start until the end of the day.
    return current.minute >= start && (end < start || current.minute < end);
  })) return true;

  const previousKey = DAY_KEYS[(DAY_KEYS.indexOf(current.day) + 6) % 7];
  if (!previousKey) return false;
  const previousDay = hours.days[previousKey];
  if (!previousDay.closed && previousDay.periods.some((period) => {
    const start = minutes(period.open);
    const end = minutes(period.close);
    return end < start && current.minute < end;
  })) return true;
  return false;
}

export function formatOperatingHours(hours: OperatingHours): string[] {
  return OPERATING_DAYS.map(({ key, label }) => {
    const day = hours.days[key];
    if (day.closed) return `${label}: Fechado`;
    return `${label}: ${day.periods.map((period) => `${period.open} às ${period.close}`).join(" e ")}`;
  });
}
