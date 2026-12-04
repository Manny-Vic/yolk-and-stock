import type { Order, PaymentMethod } from "./types";

/** Money still to refund on an order, per payment method (credit is never refunded: no cash came in). */
export function refundableByMethod(order: Pick<Order, "payments" | "refunds">): Partial<Record<PaymentMethod, number>> {
  const out: Partial<Record<PaymentMethod, number>> = {};
  for (const p of order.payments) {
    if (p.method === "credit") continue;
    out[p.method] = (out[p.method] ?? 0) + p.amount;
  }
  for (const r of order.refunds ?? []) out[r.method] = (out[r.method] ?? 0) - r.amount;
  for (const k of Object.keys(out) as PaymentMethod[]) if ((out[k] ?? 0) <= 0) delete out[k];
  return out;
}

export function refundableTotal(order: Pick<Order, "payments" | "refunds">): number {
  return Object.values(refundableByMethod(order)).reduce((s, n) => s + (n ?? 0), 0);
}

export function refundedTotal(order: Pick<Order, "refunds">): number {
  return (order.refunds ?? []).reduce((s, r) => s + r.amount, 0);
}
