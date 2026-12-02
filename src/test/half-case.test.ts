import { beforeEach, describe, expect, it } from "vitest";

import { calcLine, calcOrder } from "@/lib/calc";
import { fmtQty, parseQty } from "@/lib/money";
import { useStore } from "@/store/useStore";

describe("half cases", () => {
  it("parses whole and half cases, rejects others", () => {
    expect(parseQty("3")).toBe(3);
    expect(parseQty("0.5")).toBe(0.5);
    expect(parseQty(".5")).toBe(0.5);
    expect(parseQty("1.5")).toBe(1.5);
    expect(parseQty("½")).toBe(0.5);
    expect(parseQty("2½")).toBe(2.5);
    expect(parseQty("1/2")).toBe(0.5);
    expect(parseQty("1 1/2")).toBe(1.5);
    expect(parseQty("1,000")).toBe(1000);
    expect(parseQty("0.25")).toBeNull();
    expect(parseQty("1.3")).toBeNull();
    expect(parseQty("abc")).toBeNull();
    expect(parseQty("")).toBeNull();
    expect(parseQty("-1")).toBeNull();
  });

  it("shows halves as ½", () => {
    expect(fmtQty(0.5)).toBe("½");
    expect(fmtQty(2.5)).toBe("2½");
    expect(fmtQty(4)).toBe("4");
    expect(fmtQty(0)).toBe("0");
  });

  it("prices half a case at half the case price, rounded to the centavo", () => {
    const line = { id: "a", productId: "p", productName: "X", qty: 0.5, unitPrice: 195_001, unitCost: 0, discount: 0, discountType: "fixed" as const };
    expect(calcLine(line).total).toBe(97_501);
    expect(calcLine({ ...line, unitPrice: 195_000, qty: 1.5 }).total).toBe(292_500);
  });

  describe("store", () => {
    beforeEach(() => {
      useStore.getState().startFresh();
    });
    it("adds half cases, steps down to ½, and deducts/returns half-case stock", () => {
      const s = useStore.getState();
      const p = { id: "p-half", name: "Half test", size: "1 case", image: "", defaultPrice: 195_000, cost: 180_000, cases: 10, reserved: 0, reorderThreshold: 0, supplierId: "" };
      useStore.setState({ products: [p], settings: { ...s.settings, reserveOnConfirm: false } });
      useStore.setState({ shifts: [{ id: "s1", openedAt: new Date().toISOString(), openingFloat: 0 } as never] });
      useStore.getState().addToCart(p.id, 0.5);
      useStore.getState().addToCart(p.id, 1);
      expect(useStore.getState().cart.lines[0]!.qty).toBe(1.5);
      expect(calcOrder(useStore.getState().cart).cases).toBe(1.5);
      const id = useStore.getState().completeOrder([]);
      expect(useStore.getState().products.find((x) => x.id === p.id)!.cases).toBe(8.5);
      useStore.getState().setOrderStatus(id, "cancelled");
      expect(useStore.getState().products.find((x) => x.id === p.id)!.cases).toBe(10);
    });
  });
});
