import { describe, expect, it } from "vitest";

import { PLANS, isAccessActive, planAllows, planUserLimit } from "@/vitrinehub/plans";

const now = new Date("2027-03-10T12:00:00Z");

describe("approved plans", () => {
  it("charges 49,90 / 79,90 / 129,90 per month", () => {
    expect(PLANS.map((p) => [p.name, p.price])).toEqual([
      ["Simples", 49.9],
      ["WhatsApp", 79.9],
      ["Administrativo", 129.9],
    ]);
  });

  it("gives Simples the menu only, WhatsApp the cart, Administrativo the admin modules", () => {
    expect(planAllows("Simples", "menu")).toBe(true);
    expect(planAllows("Simples", "cart")).toBe(false);
    expect(planAllows("WhatsApp", "cart")).toBe(true);
    expect(planAllows("WhatsApp", "onlineOrders")).toBe(false);
    expect(planAllows("WhatsApp", "adminModules")).toBe(false);
    expect(planAllows("Administrativo", "onlineOrders")).toBe(true);
    expect(planAllows("Administrativo", "adminModules")).toBe(true);
  });

  it("allows 1 user on Simples and WhatsApp and 3 on Administrativo", () => {
    expect([planUserLimit("Simples"), planUserLimit("WhatsApp"), planUserLimit("Administrativo")]).toEqual([1, 1, 3]);
  });
});

describe("store access", () => {
  const base = { status: "Ativa", trialEnd: null, nextDue: null };

  it("stays open during the 14-day trial and closes when it ends", () => {
    const trial = { ...base, subStatus: "Demonstração" };
    expect(isAccessActive({ ...trial, trialEnd: "2027-03-11T12:00:00Z" }, now)).toBe(true);
    expect(isAccessActive({ ...trial, trialEnd: "2027-03-10T11:59:00Z" }, now)).toBe(false);
  });

  it("tolerates 7 days of late payment, then blocks", () => {
    const paying = { ...base, subStatus: "Atrasada" };
    expect(isAccessActive({ ...paying, nextDue: "2027-03-03" }, now)).toBe(true);
    expect(isAccessActive({ ...paying, nextDue: "2027-03-02" }, now)).toBe(false);
  });

  it("blocks cancelled, expired and suspended stores", () => {
    expect(isAccessActive({ ...base, subStatus: "Cancelada" }, now)).toBe(false);
    expect(isAccessActive({ ...base, subStatus: "Expirada" }, now)).toBe(false);
    expect(isAccessActive({ ...base, status: "Suspensa", subStatus: "Ativa" }, now)).toBe(false);
  });
});
