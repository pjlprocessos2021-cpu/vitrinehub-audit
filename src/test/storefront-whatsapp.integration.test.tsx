import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { placeCustomerOrderMock, getSessionMock, updateUserMock } = vi.hoisted(() => ({
  placeCustomerOrderMock: vi.fn(),
  getSessionMock: vi.fn(),
  updateUserMock: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: vi.fn(),
    auth: {
      getSession: getSessionMock,
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      updateUser: updateUserMock,
    },
  },
}));

vi.mock("@/lib/customer.functions", () => ({ placeCustomerOrder: placeCustomerOrderMock }));

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
      <a href={to}>{children}</a>
    ),
  };
});

import { Storefront } from "@/components/storefront/Storefront";
import type { PublicMenu } from "@/vitrinehub/public-types";
import type { OperatingHours } from "@/vitrinehub/operating-hours";

const closedHours: OperatingHours = {
  timezone: "America/Sao_Paulo",
  days: {
    sun: { closed: true, periods: [] },
    mon: { closed: true, periods: [] },
    tue: { closed: true, periods: [] },
    wed: { closed: true, periods: [] },
    thu: { closed: true, periods: [] },
    fri: { closed: true, periods: [] },
    sat: { closed: true, periods: [] },
  },
};

const menu = (onlineOrders: boolean, operatingHours: OperatingHours | null = null): PublicMenu => ({
  store: {
    name: "Loja de Teste",
    slug: "loja-de-teste",
    category: "Alimentação",
    city: "Aracaju",
    address: "Rua A, 10",
    whatsapp: "5579999999999",
    logo: "",
    logoUrl: "",
    color: "#263c7a",
  },
  available: true,
  cart: true,
  onlineOrders,
  whatsappEnabled: true,
  settings: {
    minimum: 0,
    deliveryFee: 0,
    prep: 20,
    accepts: true,
    delivery: false,
    pickup: true,
    payments: ["PIX", "Dinheiro"],
    operatingHours,
    operatingHoursConfigured: operatingHours !== null,
    menuDesign: "delivery",
  },
  products: [
    {
      id: "pizza-1",
      name: "Pizza de teste",
      category: "Pizzas",
      description: "Produto usado no teste de integração",
      price: 42,
      image: "",
    },
  ],
});

function fillCustomerForm() {
  fireEvent.change(screen.getByLabelText("Seu nome"), { target: { value: "Ana Cliente" } });
  fireEvent.change(screen.getByLabelText("Telefone / WhatsApp"), {
    target: { value: "79999999999" },
  });
}

describe("Storefront order integration", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.sessionStorage.clear();
    placeCustomerOrderMock.mockReset();
    placeCustomerOrderMock.mockResolvedValue({ code: "WEB-123456", token: "0123456789abcdef0123456789abcdef", total: 42 });
    getSessionMock.mockResolvedValue({
      data: { session: { user: { id: "customer-1", user_metadata: { full_name: "Ana Cliente", phone: "79999999999" } } } },
    });
    updateUserMock.mockResolvedValue({ error: null });
  });

  it("opens WhatsApp with the real cart and customer data for the WhatsApp plan", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    render(<Storefront menu={menu(false)} />);

    fireEvent.click(screen.getByRole("button", { name: "Adicionar" }));
    await screen.findByLabelText("Seu nome");
    fillCustomerForm();
    fireEvent.change(screen.getByLabelText("Pagamento"), { target: { value: "PIX" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar pedido pelo WhatsApp" }));

    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    const call = open.mock.calls[0];
    expect(call?.[0]).toContain("https://wa.me/5579999999999?text=");
    expect(call?.[1]).toBe("_blank");
    expect(call?.[2]).toContain("noopener");
    const message = decodeURIComponent(String(call?.[0]).split("?text=")[1] ?? "");
    expect(message).toContain("Loja de Teste");
    expect(message).toContain("Ana Cliente");
    expect(message).toContain("Pizza de teste");
    expect(message).toContain("R$ 42,00");
    expect(placeCustomerOrderMock).not.toHaveBeenCalled();
  });

  it("blocks WhatsApp checkout in the storefront when the saved schedule is closed", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    render(<Storefront menu={menu(false, closedHours)} />);

    expect(screen.getByText(/No momento, estamos fora do nosso horário/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Adicionar" })).not.toBeInTheDocument();
    expect(open).not.toHaveBeenCalled();
    expect(placeCustomerOrderMock).not.toHaveBeenCalled();
  });

  it("blocks online checkout in the storefront when the saved schedule is closed", async () => {
    render(<Storefront menu={menu(true, closedHours)} />);

    expect(screen.getByText(/No momento, estamos fora do nosso horário/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Adicionar" })).not.toBeInTheDocument();
    expect(placeCustomerOrderMock).not.toHaveBeenCalled();
  });

  it("keeps the online-order RPC flow and does not replace it with a WhatsApp deep link", async () => {
    placeCustomerOrderMock.mockResolvedValue({ code: "WEB-123456", token: "0123456789abcdef0123456789abcdef", total: 42 });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    render(<Storefront menu={menu(true)} />);

    fireEvent.click(screen.getByRole("button", { name: "Adicionar" }));
    await screen.findByLabelText("Seu nome");
    fillCustomerForm();
    fireEvent.change(screen.getByLabelText("Pagamento"), { target: { value: "PIX" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar pedido" }));

    await waitFor(() => expect(placeCustomerOrderMock).toHaveBeenCalled());
    expect(placeCustomerOrderMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          slug: "loja-de-teste",
          idempotencyKey: expect.stringMatching(/^[A-Za-z0-9_-]{16,80}$/),
          order: expect.objectContaining({
            name: "Ana Cliente",
            phone: "79999999999",
            type: "Retirada",
            payment: "PIX",
            items: [{ id: "pizza-1", qty: 1 }],
          }),
        }),
      }),
    );
    expect(await screen.findByText("Pedido WEB-123456 enviado")).toBeInTheDocument();
    expect(open).not.toHaveBeenCalled();
  });
});
