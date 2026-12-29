import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { asVh } from "@/vitrinehub/db-types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const orderSchema = z.object({
  name: z.string().min(2).max(120),
  phone: z.string().min(8).max(30),
  type: z.string().min(1).max(30),
  address: z.string().max(300),
  payment: z.string().min(1).max(60),
  notes: z.string().max(500),
  coupon: z.string().max(80),
  items: z
    .array(
      z.object({
        id: z.string().min(1).max(120),
        qty: z.number().int().min(1).max(99),
      }),
    )
    .min(1)
    .max(60),
});

export const placeCustomerOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z
      .object({
        slug: z.string().min(1).max(80),
        // One key per checkout attempt, generated in the browser; retries reuse it.
        idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,80}$/),
        order: orderSchema,
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    // Load the service-role client only inside this server handler.
    // The middleware validates the caller's Supabase access token first.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Customer id and e-mail come from the validated session, never from the browser.
    // The order and its link to the customer are written in one database transaction;
    // repeating the same key returns the order already created.
    const { data: placed, error: placeError } = await asVh(supabaseAdmin).rpc("place_order", {
      _slug: data.slug,
      _order: data.order,
      _idempotency_key: data.idempotencyKey,
      _customer_id: context.userId,
      _customer_email: typeof context.claims.email === "string" ? context.claims.email : "",
    });
    if (placeError) throw new Error(placeError.message);

    const result = placed as { code?: string; token?: string; total?: number } | null;
    if (!result?.code || !result.token) {
      throw new Error("A loja não retornou os dados de confirmação do pedido.");
    }
    return result;
  });
