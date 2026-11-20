/**
 * Tal skrevet af danske brugere. Komma er decimaltegn, punktum er tusindtalsseparator:
 *   "1.416,10" → 1416.1   "8.000" → 8000   "0,25" → 0.25
 * Et enkelt punktum, der ikke ligner tusinder, læses som decimaltegn ("1416.1" → 1416.1).
 * Tomt → null. Ugyldigt → NaN.
 */
export function parseDanishNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : Number.NaN;
  let s = String(v ?? "")
    .trim()
    .replace(/[\s ]/g, "");
  if (s === "") return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  return Number.isFinite(n) ? n : Number.NaN;
}
