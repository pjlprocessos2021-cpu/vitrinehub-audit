import { describe, expect, it } from "vitest";

import {
  WhatsAppConsentError,
  assertWhatsAppMarketingConsent,
  createWhatsAppIdempotencyKey,
  hasActiveWhatsAppMarketingConsent,
  type WhatsAppConsentEvent,
} from "@/vitrinehub/whatsapp-governance";

const scope = {
  establishmentId: "store-1",
  recipientPhone: "+55 (79) 99999-9999",
};

const consent = (
  action: "granted" | "revoked",
  occurredAt: string,
  overrides: Partial<WhatsAppConsentEvent> = {},
): WhatsAppConsentEvent => ({
  id: `consent-${action}-${occurredAt}`,
  establishmentId: "store-1",
  recipientPhone: "5579999999999",
  purpose: "comercial",
  action,
  occurredAt,
  source: "formulário de cadastro",
  noticeVersion: "2026-01",
  ...overrides,
});

describe("WhatsApp consent and idempotency governance", () => {
  it("allows a commercial campaign only for a matching active opt-in", () => {
    const events = [consent("granted", "2026-12-01T10:00:00.000Z")];

    expect(hasActiveWhatsAppMarketingConsent(events, scope)).toBe(true);
    expect(() => assertWhatsAppMarketingConsent(events, scope)).not.toThrow();
  });

  it("blocks a campaign after a later revocation", () => {
    const events = [
      consent("granted", "2026-12-01T10:00:00.000Z"),
      consent("revoked", "2026-12-02T10:00:00.000Z"),
    ];

    expect(hasActiveWhatsAppMarketingConsent(events, scope)).toBe(false);
    expect(() => assertWhatsAppMarketingConsent(events, scope)).toThrow(WhatsAppConsentError);
  });

  it("does not reuse consent across establishments or phone numbers", () => {
    const events = [consent("granted", "2026-12-01T10:00:00.000Z")];

    expect(
      hasActiveWhatsAppMarketingConsent(events, {
        establishmentId: "store-2",
        recipientPhone: scope.recipientPhone,
      }),
    ).toBe(false);
    expect(
      hasActiveWhatsAppMarketingConsent(events, {
        establishmentId: scope.establishmentId,
        recipientPhone: "+55 (79) 98888-8888",
      }),
    ).toBe(false);
  });

  it("fails closed when consent evidence is incomplete or ambiguous", () => {
    const incomplete = consent("granted", "2026-12-01T10:00:00.000Z", {
      noticeVersion: "",
    });
    const sameTimeGrantAndRevocation = [
      consent("granted", "2026-12-01T10:00:00.000Z"),
      consent("revoked", "2026-12-01T10:00:00.000Z"),
    ];

    expect(hasActiveWhatsAppMarketingConsent([incomplete], scope)).toBe(false);
    expect(hasActiveWhatsAppMarketingConsent(sameTimeGrantAndRevocation, scope)).toBe(false);
  });

  it("creates stable, scoped idempotency keys for the same logical event", () => {
    const identity = {
      establishmentId: "store-1",
      origin: "order-status",
      eventId: "order-42:accepted:version-3",
      recipient: "+55 (79) 99999-9999",
      purpose: "operacional" as const,
    };

    expect(createWhatsAppIdempotencyKey(identity)).toBe(createWhatsAppIdempotencyKey(identity));
    expect(createWhatsAppIdempotencyKey(identity)).not.toBe(
      createWhatsAppIdempotencyKey({ ...identity, eventId: "order-42:ready:version-4" }),
    );
    expect(createWhatsAppIdempotencyKey(identity)).not.toBe(
      createWhatsAppIdempotencyKey({ ...identity, establishmentId: "store-2" }),
    );
  });

  it("rejects incomplete or invalid idempotency identities", () => {
    expect(() =>
      createWhatsAppIdempotencyKey({
        establishmentId: "store-1",
        origin: "order-status",
        eventId: "",
        recipient: "123",
        purpose: "operacional",
      }),
    ).toThrow();
  });
});
