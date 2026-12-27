// One idempotency key per intentional checkout attempt.
// Retrying the same order (same store and content) after a failure or timeout
// reuses the key, so the server returns the order already created instead of
// creating another one. A changed order, or a finished one, gets a new key.

type Attempt = { key: string; fingerprint: string };

type KeyStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const storageKey = (slug: string) => `vitrinehub-checkout-attempt:${slug}`;

const newKey = () =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");

export function checkoutAttemptKey(slug: string, order: unknown, store: KeyStore | null): string {
  const fingerprint = JSON.stringify(order);
  try {
    const saved = JSON.parse(store?.getItem(storageKey(slug)) ?? "null") as Attempt | null;
    if (saved && saved.fingerprint === fingerprint && /^[A-Za-z0-9_-]{16,80}$/.test(saved.key))
      return saved.key;
  } catch {
    // Unreadable storage: fall through to a new key.
  }
  const key = newKey();
  try {
    store?.setItem(storageKey(slug), JSON.stringify({ key, fingerprint } satisfies Attempt));
  } catch {
    // Without storage the key still covers this call.
  }
  return key;
}

export function clearCheckoutAttempt(slug: string, store: KeyStore | null): void {
  try {
    store?.removeItem(storageKey(slug));
  } catch {
    // ignore
  }
}
