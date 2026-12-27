export type WhatsAppCategory = "operacional" | "comercial" | "financeiro";

export type WhatsAppTemplateId =
  | "order_received"
  | "order_confirmed"
  | "order_preparing"
  | "order_ready"
  | "order_out_for_delivery"
  | "order_completed"
  | "order_cancelled"
  | "driver_information"
  | "order_status_update"
  | "customer_welcome"
  | "purchase_thank_you"
  | "store_news"
  | "product_announcement"
  | "promotion"
  | "customer_reactivation"
  | "satisfaction_survey"
  | "payment_pending"
  | "payment_confirmed"
  | "payment_due"
  | "payment_overdue"
  | "payment_link"
  | "subscription_renewal"
  | "payment_failed"
  | "cancellation_nonpayment";

export type WhatsAppVariable =
  | "nome_cliente"
  | "nome_loja"
  | "numero_pedido"
  | "valor_total"
  | "data_vencimento"
  | "link_pagamento"
  | "forma_pagamento"
  | "endereco_entrega"
  | "itens_pedido"
  | "nome_entregador"
  | "status_pedido"
  | "telefone_loja"
  | "telefone_cliente"
  | "telefone_entregador"
  | "taxa_entrega"
  | "observacoes_pedido"
  | "link_pedido"
  | "nome_produto"
  | "descricao_produto"
  | "valor"
  | "motivo"
  | "data"
  | "nome_plano";

export type WhatsAppVariables = Partial<
  Record<WhatsAppVariable, string | number | null | undefined>
>;

export type WhatsAppTemplate = {
  id: WhatsAppTemplateId;
  category: WhatsAppCategory;
  title: string;
  body: string;
  requiredVariables: readonly WhatsAppVariable[];
  active: boolean;
};

export type WhatsAppTemplateOverride = WhatsAppTemplate;

export class WhatsAppTemplateError extends Error {
  constructor(
    message: string,
    public readonly code: "template_unavailable" | "unknown_variable" | "missing_variable" | "invalid_phone" | "invalid_link",
  ) {
    super(message);
    this.name = "WhatsAppTemplateError";
  }
}

const template = (
  id: WhatsAppTemplateId,
  category: WhatsAppCategory,
  title: string,
  body: string,
  requiredVariables: readonly WhatsAppVariable[],
): WhatsAppTemplate => ({ id, category, title, body, requiredVariables, active: true });

/** Global defaults. Store-specific overrides can be passed to resolveWhatsAppTemplate. */
export const GLOBAL_WHATSAPP_TEMPLATES: Readonly<Record<WhatsAppTemplateId, WhatsAppTemplate>> = {
  order_received: template("order_received", "operacional", "Pedido recebido",
    "*Novo pedido - {nome_loja}*\n\nPedido: {numero_pedido}\nCliente: {nome_cliente}\nTelefone: {telefone_cliente}\n\n*Itens*\n{itens_pedido}\n{taxa_entrega}\n*Total: {valor_total}*\nPagamento: {forma_pagamento}\nEndereço: {endereco_entrega}\n{observacoes_pedido}",
    ["nome_loja", "numero_pedido", "nome_cliente", "telefone_cliente", "itens_pedido", "valor_total", "forma_pagamento"]),
  order_confirmed: template("order_confirmed", "operacional", "Pedido confirmado",
    "Olá, {nome_cliente}! A loja {nome_loja} confirmou o pedido {numero_pedido}.\nTotal: {valor_total}.\nObrigado!",
    ["nome_cliente", "nome_loja", "numero_pedido"]),
  order_preparing: template("order_preparing", "operacional", "Pedido em preparo",
    "Olá, {nome_cliente}! Seu pedido {numero_pedido} na {nome_loja} já está em preparo.",
    ["nome_cliente", "nome_loja", "numero_pedido"]),
  order_ready: template("order_ready", "operacional", "Pedido pronto",
    "Olá, {nome_cliente}! Seu pedido {numero_pedido} na {nome_loja} está pronto.",
    ["nome_cliente", "nome_loja", "numero_pedido"]),
  order_out_for_delivery: template("order_out_for_delivery", "operacional", "Saiu para entrega",
    "Olá, {nome_cliente}! Seu pedido {numero_pedido} saiu para entrega. Entregador: {nome_entregador}.",
    ["nome_cliente", "numero_pedido"]),
  order_completed: template("order_completed", "operacional", "Pedido concluído",
    "Olá, {nome_cliente}! O pedido {numero_pedido} da {nome_loja} foi concluído. Agradecemos a preferência!",
    ["nome_cliente", "numero_pedido", "nome_loja"]),
  order_cancelled: template("order_cancelled", "operacional", "Pedido cancelado",
    "Olá, {nome_cliente}. O pedido {numero_pedido} da {nome_loja} foi cancelado. Motivo: {motivo}",
    ["nome_cliente", "numero_pedido", "nome_loja"]),
  driver_information: template("driver_information", "operacional", "Informações do entregador",
    "Olá, {nome_cliente}! O pedido {numero_pedido} está com {nome_entregador}. Telefone: {telefone_entregador}",
    ["nome_cliente", "numero_pedido", "nome_entregador", "telefone_entregador"]),
  order_status_update: template("order_status_update", "operacional", "Atualização do pedido",
    "Olá, {nome_cliente}! O status do pedido {numero_pedido} na {nome_loja} foi atualizado para: {status_pedido}.",
    ["nome_cliente", "numero_pedido", "nome_loja", "status_pedido"]),
  customer_welcome: template("customer_welcome", "comercial", "Boas-vindas",
    "Olá, {nome_cliente}! Seja bem-vindo(a) à {nome_loja}. Será um prazer atender você!",
    ["nome_cliente", "nome_loja"]),
  purchase_thank_you: template("purchase_thank_you", "comercial", "Agradecimento pela compra",
    "Olá, {nome_cliente}! A {nome_loja} agradece sua compra. Esperamos ver você novamente!",
    ["nome_cliente", "nome_loja"]),
  store_news: template("store_news", "comercial", "Novidades da loja",
    "Olá, {nome_cliente}! Temos novidades na {nome_loja}: {descricao_produto}",
    ["nome_cliente", "nome_loja", "descricao_produto"]),
  product_announcement: template("product_announcement", "comercial", "Divulgação de produto",
    "Olá, {nome_cliente}! Conheça {nome_produto} na {nome_loja}. {descricao_produto} Valor: {valor}.",
    ["nome_cliente", "nome_produto", "nome_loja"]),
  promotion: template("promotion", "comercial", "Promoção",
    "Olá, {nome_cliente}! A {nome_loja} preparou uma oferta: {descricao_produto}. Confira: {link_pedido}",
    ["nome_cliente", "nome_loja", "descricao_produto"]),
  customer_reactivation: template("customer_reactivation", "comercial", "Reativação de cliente",
    "Olá, {nome_cliente}! Sentimos sua falta na {nome_loja}. Temos novidades esperando por você: {link_pedido}",
    ["nome_cliente", "nome_loja"]),
  satisfaction_survey: template("satisfaction_survey", "comercial", "Pesquisa de satisfação",
    "Olá, {nome_cliente}! Como foi sua experiência com a {nome_loja}? Conte para nós: {link_pedido}",
    ["nome_cliente", "nome_loja"]),
  payment_pending: template("payment_pending", "financeiro", "Pagamento pendente",
    "Olá, {nome_cliente}. Identificamos um pagamento pendente de {valor} para {nome_loja}. Vencimento: {data_vencimento}.",
    ["nome_cliente", "valor", "nome_loja", "data_vencimento"]),
  payment_confirmed: template("payment_confirmed", "financeiro", "Pagamento confirmado",
    "Olá, {nome_cliente}! Confirmamos o pagamento de {valor} para {nome_loja}. Obrigado!",
    ["nome_cliente", "valor", "nome_loja"]),
  payment_due: template("payment_due", "financeiro", "Vencimento",
    "Olá, {nome_cliente}. O pagamento de {valor} para {nome_loja} vence em {data_vencimento}.",
    ["nome_cliente", "valor", "nome_loja", "data_vencimento"]),
  payment_overdue: template("payment_overdue", "financeiro", "Pagamento em atraso",
    "Olá, {nome_cliente}. O pagamento de {valor} para {nome_loja} está em atraso desde {data_vencimento}.",
    ["nome_cliente", "valor", "nome_loja", "data_vencimento"]),
  payment_link: template("payment_link", "financeiro", "Link de pagamento",
    "Olá, {nome_cliente}. Para pagar {valor} à {nome_loja}, acesse: {link_pagamento}",
    ["nome_cliente", "valor", "nome_loja", "link_pagamento"]),
  subscription_renewal: template("subscription_renewal", "financeiro", "Renovação",
    "Olá, {nome_cliente}. A renovação do plano {nome_plano} da {nome_loja} está prevista para {data_vencimento}. Valor: {valor}.",
    ["nome_cliente", "nome_plano", "nome_loja", "data_vencimento", "valor"]),
  payment_failed: template("payment_failed", "financeiro", "Falha no pagamento",
    "Olá, {nome_cliente}. Não foi possível confirmar o pagamento de {valor} para {nome_loja}. Motivo: {motivo}",
    ["nome_cliente", "valor", "nome_loja"]),
  cancellation_nonpayment: template("cancellation_nonpayment", "financeiro", "Cancelamento por inadimplência",
    "Olá, {nome_cliente}. O serviço {nome_plano} da {nome_loja} foi cancelado por pendência financeira. Entre em contato para regularizar.",
    ["nome_cliente", "nome_plano", "nome_loja"]),
};

export function resolveWhatsAppTemplate(
  id: WhatsAppTemplateId,
  override?: WhatsAppTemplateOverride | null,
): { template: WhatsAppTemplate; source: "establishment" | "global" } {
  if (override?.id === id && override.active) {
    return { template: override, source: "establishment" };
  }
  const global = GLOBAL_WHATSAPP_TEMPLATES[id];
  if (!global?.active) {
    throw new WhatsAppTemplateError("Não existe um modelo ativo para esta mensagem.", "template_unavailable");
  }
  return { template: global, source: "global" };
}

const SUPPORTED_VARIABLES = new Set<WhatsAppVariable>([
  "nome_cliente", "nome_loja", "numero_pedido", "valor_total", "data_vencimento",
  "link_pagamento", "forma_pagamento", "endereco_entrega", "itens_pedido",
  "nome_entregador", "status_pedido", "telefone_loja", "telefone_cliente", "telefone_entregador",
  "taxa_entrega", "observacoes_pedido", "link_pedido", "nome_produto",
  "descricao_produto", "valor", "motivo", "data", "nome_plano",
]);

export function renderWhatsAppTemplate(
  selected: WhatsAppTemplate,
  variables: WhatsAppVariables,
): string {
  const placeholders = [...selected.body.matchAll(/\{([^{}]+)\}/g)].map((match) => match[1]);
  for (const placeholder of placeholders) {
    if (!SUPPORTED_VARIABLES.has(placeholder as WhatsAppVariable)) {
      throw new WhatsAppTemplateError(`Variável desconhecida: {${placeholder}}.`, "unknown_variable");
    }
  }
  for (const required of selected.requiredVariables) {
    const value = variables[required];
    if (value === null || value === undefined || String(value).trim() === "") {
      throw new WhatsAppTemplateError(`Preencha a variável obrigatória {${required}}.`, "missing_variable");
    }
  }
  for (const [label, linkValue] of [["pagamento", variables.link_pagamento], ["pedido", variables.link_pedido]] as const) {
    if (linkValue === null || linkValue === undefined || String(linkValue).trim() === "") continue;
    let parsed: URL;
    try {
      parsed = new URL(String(linkValue));
    } catch {
      throw new WhatsAppTemplateError(`O link de ${label} é inválido.`, "invalid_link");
    }
    if (parsed.protocol !== "https:" || !parsed.hostname) {
      throw new WhatsAppTemplateError(`O link de ${label} deve utilizar HTTPS.`, "invalid_link");
    }
  }
  return selected.body
    .replace(/\{([^{}]+)\}/g, (_match, key: string) => {
      const value = variables[key as WhatsAppVariable];
      return value === null || value === undefined ? "" : String(value).trim();
    })
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function prepareWhatsAppMessage(input: {
  phone: string;
  templateId: WhatsAppTemplateId;
  variables: WhatsAppVariables;
  override?: WhatsAppTemplateOverride | null;
}): { status: "prepared"; source: "establishment" | "global"; templateId: WhatsAppTemplateId; message: string; url: string } {
  const phone = input.phone.replace(/\D/g, "");
  if (phone.length < 8 || phone.length > 15) {
    throw new WhatsAppTemplateError("O telefone do WhatsApp da loja é inválido.", "invalid_phone");
  }
  const resolved = resolveWhatsAppTemplate(input.templateId, input.override);
  const message = renderWhatsAppTemplate(resolved.template, input.variables);
  return {
    status: "prepared",
    source: resolved.source,
    templateId: input.templateId,
    message,
    url: `https://wa.me/${phone}?text=${encodeURIComponent(message)}`,
  };
}
