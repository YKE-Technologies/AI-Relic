/**
 * Elite Dangerous Galactic Standard Time (live UTC shifted forward by +1286 years, e.g. 2026 -> 3312).
 */

export const GALACTIC_YEAR_OFFSET = 1286;

const MONTHS_SHORT = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
] as const;

export function formatGalacticUtc(date: Date = new Date()): string {
  const day = String(date.getUTCDate()).padStart(2, "0");
  const mon = MONTHS_SHORT[date.getUTCMonth()];
  const year = date.getUTCFullYear() + GALACTIC_YEAR_OFFSET;
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mm = String(date.getUTCMinutes()).padStart(2, "0");
  const ss = String(date.getUTCSeconds()).padStart(2, "0");
  return `${day} ${mon} ${year} · ${hh}:${mm}:${ss} UTC`;
}

/**
 * Converts a real-world ISO day key (e.g. "2026-12-20") into Elite Dangerous
 * Galactic Standard Year ("3312-12-20"). Already-shifted years (>= 3000) or
 * non-ISO strings are returned unchanged.
 */
export function formatGalacticDayKey(dayKey: string): string {
  const m = /^(\d{4})-(\d{2}-\d{2})$/.exec(dayKey.trim());
  if (!m) return dayKey;
  const year = Number(m[1]);
  if (!Number.isFinite(year) || year >= 3000) return dayKey;
  return `${year + GALACTIC_YEAR_OFFSET}-${m[2]}`;
}
