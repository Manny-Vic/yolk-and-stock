/** All money in this app is stored as integer centavos to avoid float drift. */

export function fmtPeso(centavos: number): string {
  const sign = centavos < 0 ? "−" : "";
  const abs = Math.abs(centavos) / 100;
  return `${sign}₱${abs.toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function fmtPesoShort(centavos: number): string {
  const sign = centavos < 0 ? "−" : "";
  const v = Math.abs(centavos) / 100;
  if (v >= 1_000_000) return `${sign}₱${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 10_000) return `${sign}₱${Math.round(v / 1000)}k`;
  return `${sign}₱${v.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Parse a user-typed peso amount ("220", "220.50", "₱1,205") to centavos. */
export function parsePeso(input: string): number | null {
  const cleaned = input.replace(/[₱,\s]/g, "");
  if (cleaned === "" || !/^\d*\.?\d{0,2}$/.test(cleaned)) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100);
}

/** Parse a case quantity. Integers ≥ 0. */
export const TRAYS_PER_CASE = 12;

/** Snap a case count to whole trays (1/12 case), removing floating-point dust. */
export function snapQty(n: number): number {
  return Math.round(n * TRAYS_PER_CASE) / TRAYS_PER_CASE;
}

/** Whole trays in a case count (2.25 cases → 27 trays). */
export function toTrays(n: number): number {
  return Math.round(n * TRAYS_PER_CASE);
}

/**
 * Parse a number of cases. Accepts whole or half cases ("3", "0.5", "1½", "1/2", "1 1/2")
 * and trays ("3t", "3 trays", "1 + 3t", "2 3t" = 2 cases and 3 trays). 1 case = 12 trays.
 */
export function parseQty(input: string): number | null {
  let s = input.trim().toLowerCase().replace(/,/g, "");
  if (s === "") return null;
  let trays = 0;
  const t = s.match(/^(.*?)\s*\+?\s*(\d+)\s*(?:t|tray|trays)$/);
  if (t) {
    trays = Number(t[2]);
    s = t[1]!.trim().replace(/\+$/, "").trim();
    if (s === "") return trays > 0 ? snapQty(trays / TRAYS_PER_CASE) : null;
  }
  let half = false;
  const h = s.match(/^(\d*)\s*(?:½|1\/2)$/);
  if (h) {
    s = h[1] || "0";
    half = true;
  }
  s = s.replace(/\s/g, "");
  if (!/^\d*\.?\d*$/.test(s) || s === "" || s === ".") return null;
  const cases = Number(s) + (half ? 0.5 : 0);
  if (!Number.isFinite(cases) || !Number.isInteger(cases * 2)) return null;
  return snapQty(cases + trays / TRAYS_PER_CASE);
}

/**
 * Short case count: 3 → "3", 0.5 → "½", 2.5 → "2½", 3 trays → "3t", 2 cases 3 trays → "2 + 3t".
 */
export function fmtQty(n: number): string {
  const t = toTrays(n);
  const whole = Math.floor(t / TRAYS_PER_CASE);
  const r = t - whole * TRAYS_PER_CASE;
  if (r === 0) return String(whole);
  if (r === 6) return whole === 0 ? "½" : `${whole}½`;
  return whole === 0 ? `${r}t` : `${whole} + ${r}t`;
}

/** Full words: "1 case", "3 cases", "½ case", "1 tray", "2 cases + 3 trays". */
export function fmtCases(n: number): string {
  const t = toTrays(n);
  const whole = Math.floor(t / TRAYS_PER_CASE);
  const r = t - whole * TRAYS_PER_CASE;
  if (r === 6) return `${whole === 0 ? "½" : `${whole}½`} ${whole >= 1 ? "cases" : "case"}`;
  const c = `${whole} case${whole === 1 ? "" : "s"}`;
  const tr = `${r} tray${r === 1 ? "" : "s"}`;
  if (r === 0) return c;
  return whole === 0 ? tr : `${c} + ${tr}`;
}

/**
 * Quantity × price text for receipts: "3 × ₱1,980.00", "½ × ₱1,980.00", "3 trays × ₱165.00",
 * or "2 cases + 3 trays @ ₱1,980.00/case" for a mix.
 */
export function qtyPriceText(qty: number, unitPrice: number): string {
  const t = toTrays(qty);
  if (t % 6 === 0) return `${fmtQty(qty)} × ${fmtPeso(unitPrice)}`;
  if (t < TRAYS_PER_CASE) return `${t} tray${t === 1 ? "" : "s"} × ${fmtPeso(Math.round(unitPrice / TRAYS_PER_CASE))}`;
  return `${fmtCases(qty)} @ ${fmtPeso(unitPrice)}/case`;
}

/** "case" or "cases" for a count (½ and 1 are singular). */
export function casesWord(n: number): string {
  return n <= 1 ? "case" : "cases";
}

/** Parse a percentage 0–100. */
export function parsePercent(input: string): number | null {
  const cleaned = input.replace(/[%,\s]/g, "");
  if (cleaned === "" || !/^\d*\.?\d{0,2}$/.test(cleaned)) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return n;
}

export function todayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function fmtDate(iso: string): string {
  if (!iso) return "—";
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
}

/** Clock time of an ISO timestamp in Philippine time, e.g. "2:35 PM". Empty if unknown. */
export function fmtTime(iso: string | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Manila" });
}

export function addDaysISO(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
}
