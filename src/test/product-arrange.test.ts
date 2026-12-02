import { beforeEach, describe, expect, it } from "vitest";

import { groupProducts, moveGroup, moveProduct, sortProducts } from "@/lib/product-sort";
import type { Product } from "@/lib/types";
import { useStore } from "@/store/useStore";

const mk = (id: string, name: string, price: number, cases: number, group?: string): Product => ({
  id, name, size: "", image: "", defaultPrice: price, cost: 0, cases, reserved: 0, reorderThreshold: 0, supplierId: "", group,
});
const list = () => [
  mk("a", "Small", 198_000, 7, "Chicken"),
  mk("b", "Balut", 32_000, 89, "Balut & Maalat"),
  mk("c", "Large", 270_000, 11, "Chicken"),
  mk("d", "Pugo", 17_000, 30),
  mk("e", "Maalat", 32_000, 17, "Balut & Maalat"),
];
const ids = (ps: Product[]) => ps.map((p) => p.id);
const avail = (p: Product) => p.cases;

describe("product sorting and variety groups", () => {
  it("sorts by name, price and stock; custom keeps stored order", () => {
    const ps = list();
    expect(ids(sortProducts(ps, "custom", avail))).toEqual(["a", "b", "c", "d", "e"]);
    expect(ids(sortProducts(ps, "name", avail))).toEqual(["b", "c", "e", "d", "a"]);
    expect(ids(sortProducts(ps, "price-asc", avail))).toEqual(["d", "b", "e", "a", "c"]);
    expect(ids(sortProducts(ps, "price-desc", avail))).toEqual(["c", "a", "b", "e", "d"]);
    expect(ids(sortProducts(ps, "stock", avail))).toEqual(["b", "d", "e", "c", "a"]);
  });

  it("groups into sections in stored order with Other last", () => {
    const ps = list();
    const sections = groupProducts(ps, ps);
    expect(sections.map((s) => [s.name, ids(s.products)])).toEqual([
      ["Chicken", ["a", "c"]],
      ["Balut & Maalat", ["b", "e"]],
      ["Other", ["d"]],
    ]);
  });

  it("moves a card, and dropping on another section moves it into that group", () => {
    const ps = list();
    expect(moveProduct(ps, "c", "a", true)).toEqual({ order: ["c", "a", "b", "d", "e"] });
    expect(moveProduct(ps, "d", "b", true)).toEqual({ order: ["a", "d", "b", "c", "e"], groups: { d: "Balut & Maalat" } });
    expect(moveProduct(ps, "d", "b", false)).toEqual({ order: ["a", "d", "b", "c", "e"] });
  });

  it("moves whole sections but keeps Other at the end", () => {
    const ps = list();
    expect(moveGroup(ps, "Balut & Maalat", -1)).toEqual(["b", "e", "a", "c", "d"]);
    expect(moveGroup(ps, "Balut & Maalat", 1)).toEqual(ids(ps));
  });

  describe("store", () => {
    beforeEach(() => useStore.getState().startFresh());
    it("arrangeProducts reorders, changes groups, and never loses a product", () => {
      useStore.setState({ products: list() });
      useStore.getState().arrangeProducts(["e", "a", "zzz", "a"], { a: "  Pugo & quail ", e: "" });
      const ps = useStore.getState().products;
      expect(ids(ps)).toEqual(["e", "a", "b", "c", "d"]);
      expect(ps.find((p) => p.id === "a")!.group).toBe("Pugo & quail");
      expect(ps.find((p) => p.id === "e")!.group).toBeUndefined();
    });
  });
});
