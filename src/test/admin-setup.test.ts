import { describe, expect, it } from "vitest";

import { isSetupCodeConfigured, matchesSetupCode } from "@/vitrinehub/admin-setup";

const code = "infortec-instalacao-2027";

describe("first Administrador Geral installation code", () => {
  it("accepts only the exact code set by the platform owner", async () => {
    expect(await matchesSetupCode(code, code)).toBe(true);
    expect(await matchesSetupCode(`  ${code} `, code)).toBe(true);
    expect(await matchesSetupCode("infortec-instalacao-2026", code)).toBe(false);
    expect(await matchesSetupCode("", code)).toBe(false);
  });

  it("opens nothing while the code is not set or is too short", async () => {
    expect(isSetupCodeConfigured(undefined)).toBe(false);
    expect(isSetupCodeConfigured("curto")).toBe(false);
    expect(await matchesSetupCode("", undefined)).toBe(false);
    expect(await matchesSetupCode("", "")).toBe(false);
    expect(await matchesSetupCode("curto", "curto")).toBe(false);
  });
});
