import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { parseMenu, parseTracking } from "@/vitrinehub/public-types";

import { createPublicClient } from "./public.server";

export const getPublicMenu = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ slug: z.string().min(1).max(80) }).parse(d))
  .handler(async ({ data }) => {
    const { data: menu, error } = await createPublicClient().rpc("public_menu", { _slug: data.slug });
    if (error) {
      console.error("public_menu failed", error.message);
      return { menu: null, failed: true };
    }
    return { menu: parseMenu(menu), failed: false };
  });

export const getTracking = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ token: z.string().min(16).max(80) }).parse(d))
  .handler(async ({ data }) => {
    const { data: order, error } = await createPublicClient().rpc("track_order", { _token: data.token });
    if (error) {
      console.error("track_order failed", error.message);
      return { order: null, failed: true };
    }
    return { order: parseTracking(order), failed: false };
  });
