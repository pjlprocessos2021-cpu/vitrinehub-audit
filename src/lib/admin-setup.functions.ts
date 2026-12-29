import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { asVh } from "@/vitrinehub/db-types";
import { isSetupCodeConfigured, matchesSetupCode } from "@/vitrinehub/admin-setup";

export type AdminSetupStatus =
  // The database functions of docs/banco-referencia/0005 are not applied yet.
  | { state: "unavailable" }
  | { state: "admin" }
  | { state: "taken" }
  | { state: "open"; codeConfigured: boolean };

export type AdminClaimResult =
  { ok: true } | { ok: false; reason: "unavailable" | "not_configured" | "wrong_code" | "taken" | "no_email" };

export const getAdminSetupStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AdminSetupStatus> => {
    const db = asVh(context.supabase);
    const mine = await db.rpc("is_platform_admin");
    const exists = await db.rpc("platform_admin_exists");
    if (mine.error || exists.error) return { state: "unavailable" };
    if (mine.data === true) return { state: "admin" };
    if (exists.data === true) return { state: "taken" };
    return { state: "open", codeConfigured: isSetupCodeConfigured(process.env["INFORTEC_SETUP_CODE"]) };
  });

export const claimFirstPlatformAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ code: z.string().min(1).max(200) }).parse(input))
  .handler(async ({ data, context }): Promise<AdminClaimResult> => {
    const expected = process.env["INFORTEC_SETUP_CODE"];
    if (!isSetupCodeConfigured(expected)) return { ok: false, reason: "not_configured" };
    if (!(await matchesSetupCode(data.code, expected))) return { ok: false, reason: "wrong_code" };
    const email = context.claims.email;
    if (typeof email !== "string" || !email || context.claims.is_anonymous === true) {
      return { ok: false, reason: "no_email" };
    }
    // The caller is verified and the code matched; only now use the privileged client.
    // The database function grants the role only while no Administrador Geral exists.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const claimed = await asVh(supabaseAdmin).rpc("claim_first_platform_admin", { _user_id: context.userId });
    if (claimed.error) {
      console.error("claim_first_platform_admin", claimed.error.message);
      return { ok: false, reason: "unavailable" };
    }
    return claimed.data === true ? { ok: true } : { ok: false, reason: "taken" };
  });
