import { describe, expect, it } from "vitest";

import { checkoutAttemptKey, clearCheckoutAttempt } from "@/vitrinehub/checkout-attempt";

function memoryStore() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

const order = { name: "Ana", items: [{ id: "p1", qty: 2 }] };

describe("chave de tentativa do checkout", () => {
  it("repete a mesma chave ao tentar de novo o mesmo pedido", () => {
    const store = memoryStore();
    const first = checkoutAttemptKey("loja", order, store);
    expect(first).toMatch(/^[A-Za-z0-9_-]{16,80}$/);
    expect(checkoutAttemptKey("loja", { ...order }, store)).toBe(first);
  });

  it("gera chave nova quando o pedido muda, quando a loja muda e depois de concluído", () => {
    const store = memoryStore();
    const first = checkoutAttemptKey("loja", order, store);
    expect(checkoutAttemptKey("loja", { ...order, items: [{ id: "p1", qty: 3 }] }, store)).not.toBe(
      first,
    );
    expect(checkoutAttemptKey("outra", order, store)).not.toBe(first);
    const again = checkoutAttemptKey("loja", order, store);
    clearCheckoutAttempt("loja", store);
    expect(checkoutAttemptKey("loja", order, store)).not.toBe(again);
  });

  it("funciona sem armazenamento do navegador", () => {
    expect(checkoutAttemptKey("loja", order, null)).toMatch(/^[A-Za-z0-9_-]{16,80}$/);
  });
});
