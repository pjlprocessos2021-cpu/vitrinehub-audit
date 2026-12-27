import { describe, expect, it } from "vitest";

import {
  DEFAULT_OPERATING_TIMEZONE,
  isStoreOpen,
  parseOperatingHours,
  type OperatingHours,
} from "@/vitrinehub/operating-hours";

const schedule = (overrides: Partial<OperatingHours["days"]> = {}): OperatingHours => ({
  timezone: DEFAULT_OPERATING_TIMEZONE,
  days: {
    sun: { closed: true, periods: [] },
    mon: { closed: false, periods: [{ open: "09:00", close: "18:00" }] },
    tue: { closed: false, periods: [{ open: "09:00", close: "18:00" }] },
    wed: { closed: false, periods: [{ open: "09:00", close: "18:00" }] },
    thu: { closed: false, periods: [{ open: "09:00", close: "18:00" }] },
    fri: { closed: false, periods: [{ open: "09:00", close: "18:00" }] },
    sat: { closed: false, periods: [{ open: "09:00", close: "18:00" }] },
    ...overrides,
  },
});

// Dates below are UTC instants converted to America/Sao_Paulo (UTC-3).
describe("operating hours", () => {
  it("opens inside a configured period", () => {
    expect(isStoreOpen(schedule(), new Date("2026-12-21T15:00:00Z"))).toBe(true);
  });

  it("is closed before opening", () => {
    expect(isStoreOpen(schedule(), new Date("2026-12-21T10:00:00Z"))).toBe(false);
  });

  it("is closed after closing", () => {
    expect(isStoreOpen(schedule(), new Date("2026-12-21T22:00:00Z"))).toBe(false);
  });

  it("respects a day marked closed", () => {
    const hours = schedule({ mon: { closed: true, periods: [] } });
    expect(isStoreOpen(hours, new Date("2026-12-21T15:00:00Z"))).toBe(false);
  });

  it("supports two separate periods in one day", () => {
    const hours = schedule({
      mon: { closed: false, periods: [{ open: "11:00", close: "14:00" }, { open: "18:00", close: "23:00" }] },
    });
    expect(isStoreOpen(hours, new Date("2026-12-21T17:00:00Z"))).toBe(false);
    expect(isStoreOpen(hours, new Date("2026-12-21T21:00:00Z"))).toBe(true);
  });

  it("supports periods that cross midnight and attributes the after-midnight time to the previous day", () => {
    const hours = schedule({ mon: { closed: false, periods: [{ open: "22:00", close: "02:00" }] } });
    expect(isStoreOpen(hours, new Date("2026-12-22T03:30:00Z"))).toBe(true);
    expect(isStoreOpen(hours, new Date("2026-12-22T02:00:00Z"))).toBe(true); // Monday 23:00
    expect(isStoreOpen(hours, new Date("2026-12-22T00:00:00Z"))).toBe(false); // Monday 21:00
    expect(isStoreOpen(hours, new Date("2026-12-22T06:00:00Z"))).toBe(false);
  });

  it("fails closed for malformed saved schedules and preserves stores without a schedule", () => {
    expect(parseOperatingHours({ timezone: "invalid", days: {} })).toBeNull();
    expect(isStoreOpen(null, new Date("2026-12-21T15:00:00Z"))).toBeNull();
  });

  it("keeps different establishments' schedules independent", () => {
    const storeOne = schedule();
    const storeTwo = schedule({ mon: { closed: true, periods: [] } });
    const instant = new Date("2026-12-21T15:00:00Z");

    expect(isStoreOpen(storeOne, instant)).toBe(true);
    expect(isStoreOpen(storeTwo, instant)).toBe(false);
  });

  it("parses a valid schedule without changing its store-specific data", () => {
    const original = schedule();
    expect(parseOperatingHours(original)).toEqual(original);
  });
});
