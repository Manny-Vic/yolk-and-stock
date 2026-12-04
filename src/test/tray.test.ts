import { beforeEach, describe, expect, it } from "vitest";

import { calcLine } from "@/lib/calc";
import { fmtCases, fmtQty, parseQty, qtyPriceText } from "@/lib/money";
import { sellsByTray } from "@/lib/tray";
import { receiptHtml } from "@/components/pos/receipt";
import { useStore } from "@/store/useStore";

const T = 1 / 12;

describe("trays (1 case = 12 trays)", () => {
  it("parses trays and mixes", () => {
    expect(parseQty("1t")).toBeCloseTo(T, 12);
    expect(parseQty("3 trays")).toBeCloseTo(0.25, 12);
    expect(parseQty("2 + 3t")).toBeCloseTo(2.25, 12);
    expect(parseQty("2 3t")).toBeCloseTo(2.25, 12);
    expect(parseQty("1½ + 1 tray")).toBeCloseTo(1.5 + T, 12);
    expect(parseQty("12t")).toBe(1);
    expect(parseQty("0t")).toBeNull();
    expect(parseQty("2")).toBe(2);
    expect(parseQty("0.5")).toBe(0.5);
    expect(parseQty("0.25")).toBeNull();
  });

  it("formats trays", () => {
    expect(fmtQty(T)).toBe("1t");
    expect(fmtQty(2 + 3 * T)).toBe("2 + 3t");
    expect(fmtQty(6 * T)).toBe("½");
    expect(fmtQty(12 * T)).toBe("1");
    expect(fmtCases(T)).toBe("1 tray");
    expect(fmtCases(5 * T)).toBe("5 trays");
    expect(fmtCases(2 + T)).toBe("2 cases + 1 tray");
    expect(fmtCases(0.5)).toBe("½ case");
    expect(fmtCases(1)).toBe("1 case");
    expect(qtyPriceText(3 * T, 198_000)).toBe("3 trays × ₱165.00");
    expect(qtyPriceText(2 + 3 * T, 198_000)).toBe("2 cases + 3 trays @ ₱1,980.00/case");
    expect(qtyPriceText(2, 198_000)).toBe("2 × ₱1,980.00");
  });

  it("prices a tray at the case price ÷ 12", () => {
    const line = { id: "a", productId: "p", productName: "X", qty: T, unitPrice: 198_000, unitCost: 0, discount: 0, discountType: "fixed" as const };
    expect(calcLine(line).total).toBe(16_500);
    expect(calcLine({ ...line, qty: 5 * T, unitPrice: 216_000 }).total).toBe(90_000);
  });

  it("turns the tray button on for cases and off for tray/box products", () => {
    expect(sellsByTray({ size: "1case" })).toBe(true);
    expect(sellsByTray({ size: "12 trays/case" })).toBe(true);
    expect(sellsByTray({ size: "30pcs/tray" })).toBe(false);
    expect(sellsByTray({ size: "Per tray" })).toBe(false);
    expect(sellsByTray({ size: "100pcs/box" })).toBe(false);
    expect(sellsByTray({ size: "30pcs/tray", sellByTray: true })).toBe(true);
  });

  describe("store", () => {
    beforeEach(() => useStore.getState().startFresh());
    it("adds trays with no rounding dust, deducts and returns stock across several lines", () => {
      const s = useStore.getState();
      const p = { id: "p1", name: "Small dti", size: "1case", image: "", defaultPrice: 198_000, cost: 180_000, cases: 10, reserved: 0, reorderThreshold: 0, supplierId: "" };
      useStore.setState({
        products: [p],
        settings: { ...s.settings, reserveOnConfirm: false, separateLinesOnRepeat: true },
        shifts: [{ id: "s1", openedAt: new Date().toISOString(), openingFloat: 0 } as never],
      });
      for (let i = 0; i < 7; i++) useStore.getState().addToCart("p1", T); // 7 separate tray lines
      useStore.getState().addToCart("p1", 1);
      const lines = useStore.getState().cart.lines;
      expect(lines).toHaveLength(8);
      const id = useStore.getState().completeOrder([]);
      expect(useStore.getState().products[0]!.cases).toBe(Math.round((10 - 1 - 7 / 12) * 12) / 12);
      expect(fmtQty(useStore.getState().products[0]!.cases)).toBe("8 + 5t");
      useStore.getState().setOrderStatus(id, "cancelled");
      expect(useStore.getState().products[0]!.cases).toBe(10);
    });

    it("blocks an order when several lines together exceed stock", () => {
      const s = useStore.getState();
      const p = { id: "p1", name: "Small dti", size: "1case", image: "", defaultPrice: 198_000, cost: 0, cases: 1, reserved: 0, reorderThreshold: 0, supplierId: "" };
      useStore.setState({ products: [p], settings: { ...s.settings, reserveOnConfirm: false, separateLinesOnRepeat: true }, shifts: [{ id: "s1", openedAt: new Date().toISOString(), openingFloat: 0 } as never] });
      useStore.getState().addToCart("p1", 1);
      useStore.getState().addToCart("p1", T);
      expect(() => useStore.getState().completeOrder([])).toThrow(/only 1 case available/);
    });

    it("prints trays on the receipt", () => {
      const html = receiptHtml(
        { id: "O", createdAt: "2026-12-04T06:00:00Z", date: "2026-12-04", customerId: null, customerName: "Walk-in Customer", source: "Walk-in", fulfillment: "delivery", deliveryFee: 0, orderDiscount: 0, orderDiscountType: "fixed", lines: [{ id: "l", productId: "p", productName: "Small dti", qty: 3 * T, unitPrice: 198_000, unitCost: 0, discount: 0, discountType: "fixed" }], payments: [], status: "confirmed", reservedCases: 0, stockDeducted: true },
        useStore.getState().settings,
      );
      expect(html).toContain("3 trays × ₱165.00");
      expect(html).toContain("₱495.00");
    });
  });
});
