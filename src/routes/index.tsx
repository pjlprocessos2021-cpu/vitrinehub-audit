import { createFileRoute, redirect } from "@tanstack/react-router";

// The panel lives at /painel behind sign-in. Old tracking links (/?acompanhar=...) keep working.
export const Route = createFileRoute("/")({
  validateSearch: (s: Record<string, unknown>): { acompanhar?: string } => {
    const token = s["acompanhar"];
    return typeof token === "string" && token ? { acompanhar: token } : {};
  },
  beforeLoad: ({ search }) => {
    if (search.acompanhar) {
      throw redirect({ to: "/acompanhar/$token", params: { token: search.acompanhar } });
    }
    throw redirect({ to: "/painel" });
  },
});
