import { beforeEach, describe, expect, it } from "vitest";

import { accountBalances } from "@/lib/derive";
import { refundableTotal } from "@/lib/refund";
import { shiftSummary } from "@/lib/shift";
import { useStore } from "@/store/useStore";

const cashClosing = () => {
  const s = useStore.getState();
  return accountBalances(s.accounts, s.cashEntries)["acc-cash"]!.closing;
};

function paidOrder(amount = 6_300_00) {
  const s = useStore.getState();
  const p = { id: "p1", name: "Small", size: "1case", image: "", defaultPrice: amount, cost: 0, cases: 10, reserved: 0, reorderThreshold: 0, supplierId: "" };
  useStore.setState({
    products: [p],
    settings: { ...s.settings, reserveOnConfirm: false },
    shifts: [{ id: "old", openedAt: "2026-11-20T00:00:00Z", openingFloat: 0 } as never],
  });
  useStore.getState().addToCart("p1", 1);
  const id = useStore.getState().completeOrder([{ method: "cash", amount, verified: true } as never]);
  return id;
}

describe("refunds for cancelled orders", () => {
  beforeEach(() => {
    useStore.getState().startFresh();
  });

  it("only refunds cancelled orders", () => {
    const id = paidOrder();
    expect(useStore.getState().refundOrder(id, "returned")).toMatch(/Only cancelled/);
  });

  it("void takes the money out on the original shift and date, once", () => {
    const id = paidOrder();
    expect(cashClosing()).toBe(6_300_00);
    useStore.getState().setOrderStatus(id, "cancelled");
    expect(cashClosing()).toBe(6_300_00); // cancelling alone keeps payments
    const order = () => useStore.getState().orders.find((o) => o.id === id)!;
    expect(refundableTotal(order())).toBe(6_300_00);

    // a new shift is open now; a void must not touch it
    useStore.setState((s) => ({ shifts: [{ ...s.shifts[0]!, closedAt: "2026-11-20T10:00:00Z" } as never, { id: "today", openedAt: new Date().toISOString(), openingFloat: 0 } as never] }));
    expect(useStore.getState().refundOrder(id, "void", "checking stock")).toBeNull();

    expect(cashClosing()).toBe(0);
    expect(refundableTotal(order())).toBe(0);
    const e = useStore.getState().cashEntries.at(-1)!;
    expect(e).toMatchObject({ kind: "refund", direction: "out", shiftId: "old", date: order().date, ref: id });
    expect(shiftSummary({ id: "old", openingFloat: 0 }, useStore.getState().cashEntries).expectedCash).toBe(0);
    expect(shiftSummary({ id: "today", openingFloat: 0 }, useStore.getState().cashEntries).expectedCash).toBe(0);
    expect(useStore.getState().refundOrder(id, "void")).toMatch(/Nothing left/);
    expect(order().payments).toHaveLength(1); // original payment stays visible
  });

  it("returned refund comes out of today's shift", () => {
    const id = paidOrder(1_000_00);
    useStore.getState().setOrderStatus(id, "cancelled");
    useStore.setState((s) => ({ shifts: [{ ...s.shifts[0]!, closedAt: "2026-11-20T10:00:00Z" } as never, { id: "today", openedAt: new Date().toISOString(), openingFloat: 5_000_00 } as never] }));
    useStore.getState().refundOrder(id, "returned");
    expect(shiftSummary({ id: "today", openingFloat: 5_000_00 }, useStore.getState().cashEntries).expectedCash).toBe(4_000_00);
    expect(useStore.getState().auditLog[0]!.action).toBe("Order refunded");
  });
});
