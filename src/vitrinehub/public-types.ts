import { parseOperatingHours, type OperatingHours } from "@/vitrinehub/operating-hours";

// Shapes returned by the public_menu and track_order database functions.
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
};

export type PublicStore = {
  name: string;
  slug: string;
  category: string;
  city: string;
  address: string;
  whatsapp: string;
  logo: string;
  logoUrl: string;
  color: string;
};

export type MenuProduct = {
  id: string;
  name: string;
  category: string;
  description: string;
  price: number;
  image: string;
};

export type MenuSettings = {
  minimum: number;
  deliveryFee: number;
  prep: number;
  accepts: boolean;
  delivery: boolean;
  pickup: boolean;
  payments: string[];
  operatingHours: OperatingHours | null;
  operatingHoursConfigured: boolean;
  menuDesign: "mesa" | "delivery" | "minimal";
};

export type PublicMenu = {
  store: PublicStore;
  available: boolean;
  cart: boolean;
  onlineOrders: boolean;
  whatsappEnabled: boolean;
  settings: MenuSettings;
  products: MenuProduct[];
};

export type Tracking = {
  code: string;
  status: string;
  type: string;
  customer: string;
  payment: string;
  driverName: string;
  total: number;
  items: { name: string; qty: number; price: number }[];
  store: PublicStore;
};

function parseStore(v: unknown): PublicStore {
  const s = isObj(v) ? v : {};
  return {
    name: str(s["name"]),
    slug: str(s["slug"]),
    category: str(s["category"]),
    city: str(s["city"]),
    address: str(s["address"]),
    whatsapp: str(s["whatsapp"]).replace(/\D/g, ""),
    logo: str(s["logo"]),
    logoUrl: /^https:\/\//.test(str(s["logoUrl"])) ? str(s["logoUrl"]) : "",
    color: /^#[0-9a-fA-F]{6}$/.test(str(s["color"])) ? str(s["color"]) : "#263c7a",
  };
}

export function parseMenu(v: unknown): PublicMenu | null {
  if (!isObj(v)) return null;
  const cfg = isObj(v["settings"]) ? v["settings"] : {};
  const payments = Array.isArray(cfg["payments"]) ? cfg["payments"].filter((p) => typeof p === "string") : [];
  return {
    store: parseStore(v["store"]),
    available: v["available"] === true,
    cart: v["cart"] === true,
    onlineOrders: v["onlineOrders"] === true,
    // The public_menu RPC exposes cart only for plans that include WhatsApp messaging.
    whatsappEnabled: v["cart"] === true,
    settings: {
      minimum: num(cfg["minimum"]),
      deliveryFee: num(cfg["deliveryFee"]),
      prep: num(cfg["prep"]),
      accepts: cfg["accepts"] !== false,
      delivery: cfg["delivery"] !== false,
      pickup: cfg["pickup"] !== false,
      payments: payments.length > 0 ? payments : ["PIX", "Dinheiro"],
      operatingHours: parseOperatingHours(cfg["operatingHours"]),
      operatingHoursConfigured: Object.prototype.hasOwnProperty.call(cfg, "operatingHours"),
      menuDesign: cfg["menuDesign"] === "mesa" || cfg["menuDesign"] === "minimal" ? cfg["menuDesign"] : "delivery",
    },
    products: (Array.isArray(v["products"]) ? v["products"] : []).filter(isObj).map((p) => ({
      id: str(p["id"]),
      name: str(p["name"]),
      category: str(p["category"]) || "Cardápio",
      description: str(p["description"]),
      price: num(p["price"]),
      image: /^https?:\/\//.test(str(p["image"])) ? str(p["image"]) : "",
    })),
  };
}

export function parseTracking(v: unknown): Tracking | null {
  if (!isObj(v)) return null;
  return {
    code: str(v["code"]),
    status: str(v["status"]) || "Novo",
    type: str(v["type"]),
    customer: str(v["customer"]),
    payment: str(v["payment"]),
    driverName: str(v["driverName"]),
    total: num(v["total"]),
    items: (Array.isArray(v["items"]) ? v["items"] : []).filter(isObj).map((i) => ({
      name: str(i["name"]),
      qty: num(i["qty"], 1),
      price: num(i["price"]),
    })),
    store: parseStore(v["store"]),
  };
}

export const money = (value: number): string =>
  value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
