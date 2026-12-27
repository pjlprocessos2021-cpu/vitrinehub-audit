// Approved commercial rules. The database enforces the same rules (plan_level, plan_user_limit,
// est_active, can_write); this module drives what the panel and the public menu show.
export const PLAN_NAMES = ["Simples", "WhatsApp", "Administrativo"] as const;
export type PlanName = (typeof PLAN_NAMES)[number];

export const TRIAL_DAYS = 14;
export const LATE_TOLERANCE_DAYS = 7;
const UNLIMITED = 999999;

export const PLANS = [
  {
    name: "Simples",
    price: 49.9,
    stores: 1,
    products: UNLIMITED,
    categories: UNLIMITED,
    users: 1,
    features: "Produtos e categorias ilimitados, cardápio público e 1 usuário. Sem pedidos online.",
  },
  {
    name: "WhatsApp",
    price: 79.9,
    stores: 1,
    products: UNLIMITED,
    categories: UNLIMITED,
    users: 1,
    features:
      "Tudo do Simples + carrinho, pedidos pelo WhatsApp, entrega e retirada. 1 usuário.",
  },
  {
    name: "Administrativo",
    price: 129.9,
    stores: 1,
    products: UNLIMITED,
    categories: UNLIMITED,
    users: 3,
    features:
      "Tudo do WhatsApp + pedidos administrativos, clientes, estoque, financeiro, cupons e relatórios. Até 3 usuários.",
  },
] as const;

export function isPlanName(value: unknown): value is PlanName {
  return typeof value === "string" && (PLAN_NAMES as readonly string[]).includes(value);
}

export function planLevel(plan: string): number {
  return (PLAN_NAMES as readonly string[]).indexOf(plan) + 1;
}

export type PlanFeature = "menu" | "cart" | "onlineOrders" | "adminModules";

export function planAllows(plan: string, feature: PlanFeature): boolean {
  const level = planLevel(plan);
  if (feature === "menu") return level >= 1;
  if (feature === "cart") return level >= 2;
  return level >= 3;
}

export function planUserLimit(plan: string): number {
  return plan === "Administrativo" ? 3 : 1;
}

export type AccessState = {
  status: string;
  subStatus: string;
  trialEnd: string | null;
  nextDue: string | null;
};

const PAYING = ["Ativa", "Atrasada", "Pendente", "Pago"];

// Open during the trial; once paying, open until 7 days after the due date. Suspended, expired
// and cancelled stores keep their data but are read-only.
export function isAccessActive(state: AccessState, now: Date = new Date()): boolean {
  if (state.status === "Suspensa") return false;
  if (state.subStatus === "Demonstração") {
    return state.trialEnd !== null && new Date(state.trialEnd).getTime() > now.getTime();
  }
  if (!PAYING.includes(state.subStatus)) return false;
  if (!state.nextDue) return true;
  const limit = new Date(`${state.nextDue}T00:00:00Z`);
  limit.setUTCDate(limit.getUTCDate() + LATE_TOLERANCE_DAYS);
  return now.toISOString().slice(0, 10) <= limit.toISOString().slice(0, 10);
}
