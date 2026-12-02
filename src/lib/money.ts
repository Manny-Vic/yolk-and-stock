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
/**
 * Parse a number of cases. Whole cases or half cases: "3", "0.5", ".5", "1.5", "½", "1½", "1/2", "1 1/2".
 * Anything that is not a multiple of ½ is rejected.
 */
export function parseQty(input: string): number | null {
  let s = input.trim().replace(/,/g, "");
  if (s === "") return null;
  let half = false;
  const h = s.match(/^(\d*)\s*(?:½|1\/2)$/);
  if (h) {
    s = h[1] || "0";
    half = true;
  }
  s = s.replace(/\s/g, "");
  if (!/^\d*\.?\d*$/.test(s) || s === "" || s === ".") return null;
  const n = Number(s) + (half ? 0.5 : 0);
  if (!Number.isFinite(n) || !Number.isInteger(n * 2)) return null;
  return n;
}

/** Show a case count with halves as "½": 0.5 → "½", 2.5 → "2½", 3 → "3". */
export function fmtQty(n: number): string {
  const whole = Math.floor(n);
  const hasHalf = Math.abs(n - whole - 0.5) < 1e-9;
  if (!hasHalf) return String(Math.round(n));
  return whole === 0 ? "½" : `${whole}½`;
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
