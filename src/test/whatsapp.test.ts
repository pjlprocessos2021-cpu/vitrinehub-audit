import { describe, expect, it } from "vitest";

import {
  GLOBAL_WHATSAPP_TEMPLATES,
  WhatsAppTemplateError,
  prepareWhatsAppMessage,
  renderWhatsAppTemplate,
  resolveWhatsAppTemplate,
} from "@/vitrinehub/whatsapp";

describe("central WhatsApp template library", () => {
  it("contains operational, commercial and financial global templates", () => {
    const categories = new Set(Object.values(GLOBAL_WHATSAPP_TEMPLATES).map((item) => item.category));
    expect(categories).toEqual(new Set(["operacional", "comercial", "financeiro"]));
  });

  it("uses an active establishment override before the global template", () => {
    const override = {
      ...GLOBAL_WHATSAPP_TEMPLATES.order_confirmed,
      body: "Olá {nome_cliente}, pedido {numero_pedido} confirmado pela loja {nome_loja}.",
    };
    expect(resolveWhatsAppTemplate("order_confirmed", override).source).toBe("establishment");
    expect(resolveWhatsAppTemplate("order_confirmed", { ...override, active: false }).source).toBe("global");
  });

  it("renders the order template and encodes a WhatsApp deep link", () => {
    const result = prepareWhatsAppMessage({
      phone: "+55 (79) 99999-9999",
      templateId: "order_received",
      variables: {
        nome_loja: "Loja Central",
        numero_pedido: "WEB-123456",
        nome_cliente: "Ana",
        telefone_cliente: "79999999999",
        itens_pedido: "2x Pizza",
        valor_total: "R$ 60,00",
        forma_pagamento: "PIX",
      },
    });
    expect(result.status).toBe("prepared");
    expect(result.url).toContain("https://wa.me/5579999999999?text=");
    expect(result.message).toContain("WEB-123456");
  });

  it("rejects missing required variables and unknown placeholders", () => {
    expect(() => renderWhatsAppTemplate(GLOBAL_WHATSAPP_TEMPLATES.order_confirmed, {})).toThrow(
      WhatsAppTemplateError,
    );
    expect(() =>
      renderWhatsAppTemplate(
        { ...GLOBAL_WHATSAPP_TEMPLATES.order_confirmed, body: "Olá {variavel_inexistente}" },
        {},
      ),
    ).toThrow(/Variável desconhecida/);
  });

  it("requires the driver contact and rejects unsafe order links", () => {
    expect(() => renderWhatsAppTemplate(GLOBAL_WHATSAPP_TEMPLATES.driver_information, {
      nome_cliente: "Ana", numero_pedido: "WEB-123", nome_entregador: "Carlos",
    })).toThrow(/telefone_entregador/);
    expect(() => renderWhatsAppTemplate(GLOBAL_WHATSAPP_TEMPLATES.promotion, {
      nome_cliente: "Ana", nome_loja: "Loja", descricao_produto: "Oferta", link_pedido: "javascript:alert(1)",
    })).toThrow(/HTTPS/);
  });

  it("rejects invalid phone numbers and non-HTTPS payment links", () => {
    expect(() =>
      prepareWhatsAppMessage({ phone: "123", templateId: "order_confirmed", variables: {} }),
    ).toThrow(/telefone/i);
    expect(() =>
      renderWhatsAppTemplate(GLOBAL_WHATSAPP_TEMPLATES.payment_link, {
        nome_cliente: "Ana",
        valor: "R$ 10,00",
        nome_loja: "Loja",
        link_pagamento: "http://example.com/pay",
      }),
    ).toThrow(/HTTPS/);
  });
});
