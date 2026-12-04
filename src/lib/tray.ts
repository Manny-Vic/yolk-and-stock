import type { Product } from "./types";

/**
 * Products already counted per tray or box (size like "30pcs/tray", "Per tray", "100pcs/box")
 * can't be split into trays, so the tray button is off for them unless turned on by hand.
 */
export function sellsByTray(p: Pick<Product, "size" | "sellByTray">): boolean {
  if (p.sellByTray !== undefined) return p.sellByTray;
  return !/\/\s*tray\b|per\s*tray|^\s*1?\s*tray\b|box/i.test(p.size ?? "");
}
