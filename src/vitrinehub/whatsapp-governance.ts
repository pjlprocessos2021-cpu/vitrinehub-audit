import type { WhatsAppCategory, WhatsAppTemplateId } from "./whatsapp";

export type WhatsAppConsentAction = "granted" | "revoked";

export type WhatsAppConsentEvent = {
  id: string;
  establishmentId: string;
  recipientPhone: string;
  purpose: "comercial";
  action: WhatsAppConsentAction;
  occurredAt: string;
  source: string;
  noticeVersion: string;
};

export type WhatsAppConsentScope = {
  establishmentId: string;
  recipientPhone: string;
};

export class WhatsAppConsentError extends Error {
  constructor() {
    super("Campanha comercial bloqueada: não há consentimento ativo registrado para este telefone.");
    this.name = "WhatsAppConsentError";
  }
}

export function normalizeWhatsAppPhone(phone: string): string {
  return phone.replace(/\D/g, "");
}

/**
 * Consent is scoped to one establishment and one phone. A revocation at the
 * latest timestamp wins, so ambiguous same-time records fail closed.
 */
export function hasActiveWhatsAppMarketingConsent(
  events: readonly WhatsAppConsentEvent[],
  scope: WhatsAppConsentScope,
): boolean {
  const phone = normalizeWhatsAppPhone(scope.recipientPhone);
  if (!scope.establishmentId.trim() || phone.length < 8 || phone.length > 15) return false;

  const matching = events.filter((event) => {
    const timestamp = Date.parse(event.occurredAt);
    return (
      event.establishmentId === scope.establishmentId &&
      normalizeWhatsAppPhone(event.recipientPhone) === phone &&
      event.purpose === "comercial" &&
      Boolean(event.id.trim()) &&
      Boolean(event.source.trim()) &&
      Boolean(event.noticeVersion.trim()) &&
      Number.isFinite(timestamp)
    );
  });
  if (matching.length === 0) return false;

  const latestTimestamp = Math.max(...matching.map((event) => Date.parse(event.occurredAt)));
  const latest = matching.filter((event) => Date.parse(event.occurredAt) === latestTimestamp);
  if (latest.some((event) => event.action === "revoked")) return false;
  return latest.some((event) => event.action === "granted");
}

export function assertWhatsAppMarketingConsent(
  events: readonly WhatsAppConsentEvent[],
  scope: WhatsAppConsentScope,
): void {
  if (!hasActiveWhatsAppMarketingConsent(events, scope)) {
    throw new WhatsAppConsentError();
  }
}

export type WhatsAppIdempotencyIdentity = {
  establishmentId: string;
  origin: string;
  eventId: string;
  recipient: string;
  purpose: WhatsAppCategory;
};

/**
 * Stable logical identity for one notification. The database adapter must
 * enforce a UNIQUE constraint on this key; this function alone is not an
 * atomic deduplication mechanism.
 */
export function createWhatsAppIdempotencyKey(identity: WhatsAppIdempotencyIdentity): string {
  const parts = [
    identity.establishmentId.trim(),
    identity.origin.trim(),
    identity.eventId.trim(),
    normalizeWhatsAppPhone(identity.recipient),
    identity.purpose,
  ];
  if (parts.some((part) => !part)) {
    throw new Error("A chave de idempotência exige loja, origem, evento, destinatário e finalidade.");
  }
  const establishmentId = parts[0] ?? "";
  const recipientPhone = parts[3] ?? "";
  if (!establishmentId || recipientPhone.length < 8 || recipientPhone.length > 15) {
    throw new Error("A identidade da notificação contém loja ou telefone inválido.");
  }
  return `vh-wa:v1:${encodeURIComponent(JSON.stringify(parts))}`;
}

export type WhatsAppMessageStatus =
  | "prepared"
  | "open_requested"
  | "sent"
  | "delivered"
  | "read"
  | "failed";

export type WhatsAppHistoryRecord = {
  id: string;
  establishmentId: string;
  idempotencyKey: string;
  origin: string;
  eventId: string;
  recipientPhone: string;
  category: WhatsAppCategory;
  templateId: WhatsAppTemplateId;
  templateSource: "global" | "establishment";
  status: WhatsAppMessageStatus;
  preparedAt: string;
};

export type WhatsAppHistoryEvent = {
  id: string;
  messageId: string;
  status: WhatsAppMessageStatus;
  occurredAt: string;
  providerEventId?: string;
  detailCode?: string;
};

/**
 * Contract for the future Supabase adapter. reserve must be atomic and backed
 * by a database uniqueness constraint on (establishment_id, idempotency_key).
 * A browser-side read-then-write implementation does not satisfy this contract.
 */
export interface WhatsAppHistoryRepository {
  reserve(record: WhatsAppHistoryRecord): Promise<{
    created: boolean;
    record: WhatsAppHistoryRecord;
  }>;
  appendEvent(event: WhatsAppHistoryEvent): Promise<void>;
  list(establishmentId: string, limit: number): Promise<WhatsAppHistoryRecord[]>;
}

/** Consent events are append-only; revocation creates a new event. */
export interface WhatsAppConsentRepository {
  append(event: WhatsAppConsentEvent): Promise<void>;
  list(establishmentId: string, recipientPhone: string): Promise<WhatsAppConsentEvent[]>;
}
