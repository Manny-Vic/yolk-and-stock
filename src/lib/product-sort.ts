import type { Product, ProductSort } from "./types";

export const OTHER_GROUP = "Other";

export const SORT_LABELS: Record<ProductSort, string> = {
  custom: "My order",
  name: "Name A–Z",
  "price-asc": "Price: low to high",
  "price-desc": "Price: high to low",
  stock: "Most stock first",
};

/** Sort products for display. "custom" keeps the stored (dragged) order. Ties keep stored order. */
export function sortProducts(products: Product[], sort: ProductSort, available: (p: Product) => number): Product[] {
  if (sort === "custom") return products.slice();
  const idx = new Map(products.map((p, i) => [p.id, i]));
  const cmp: Record<Exclude<ProductSort, "custom">, (a: Product, b: Product) => number> = {
    name: (a, b) => a.name.localeCompare(b.name, "en", { numeric: true, sensitivity: "base" }),
    "price-asc": (a, b) => a.defaultPrice - b.defaultPrice,
    "price-desc": (a, b) => b.defaultPrice - a.defaultPrice,
    stock: (a, b) => available(b) - available(a),
  };
  return products.slice().sort((a, b) => cmp[sort](a, b) || idx.get(a.id)! - idx.get(b.id)!);
}

export function groupName(p: Product): string {
  return p.group?.trim() || OTHER_GROUP;
}

/**
 * Split products into variety sections. Sections appear in the order their first product
 * appears in the stored order; "Other" (no group) always goes last.
 */
export function groupProducts(stored: Product[], sorted: Product[]): { name: string; products: Product[] }[] {
  const order: string[] = [];
  for (const p of stored) {
    const g = groupName(p);
    if (!order.includes(g)) order.push(g);
  }
  order.sort((a, b) => Number(a === OTHER_GROUP) - Number(b === OTHER_GROUP));
  return order
    .map((name) => ({ name, products: sorted.filter((p) => groupName(p) === name) }))
    .filter((s) => s.products.length > 0);
}

/** All distinct variety group names in stored order (without "Other"). */
export function groupNames(products: Product[]): string[] {
  const out: string[] = [];
  for (const p of products) {
    const g = p.group?.trim();
    if (g && !out.includes(g)) out.push(g);
  }
  return out;
}

/**
 * Move product `activeId` to where `overId` is. If they are in different sections (and grouping is on),
 * the product joins `overId`'s section. Returns the new full id order and any group change.
 */
export function moveProduct(
  stored: Product[],
  activeId: string,
  overId: string,
  grouped: boolean,
): { order: string[]; groups?: Record<string, string | undefined> } {
  const ids = stored.map((p) => p.id);
  const from = ids.indexOf(activeId);
  const to = ids.indexOf(overId);
  if (from < 0 || to < 0 || from === to) return { order: ids };
  const next = ids.slice();
  next.splice(from, 1);
  next.splice(to, 0, activeId);
  if (!grouped) return { order: next };
  const active = stored[from]!;
  const over = stored[to]!;
  if (groupName(active) === groupName(over)) return { order: next };
  return { order: next, groups: { [activeId]: over.group?.trim() || undefined } };
}

/** Move a whole variety section up (-1) or down (+1) among the sections. */
export function moveGroup(stored: Product[], name: string, dir: -1 | 1): string[] {
  const sections = groupProducts(stored, stored);
  const i = sections.findIndex((s) => s.name === name);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= sections.length || name === OTHER_GROUP || sections[j]!.name === OTHER_GROUP) {
    return stored.map((p) => p.id);
  }
  [sections[i], sections[j]] = [sections[j]!, sections[i]!];
  return sections.flatMap((s) => s.products.map((p) => p.id));
}
