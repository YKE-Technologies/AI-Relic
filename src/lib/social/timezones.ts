/**
 * Squadron timezone resolver for YTEC shift coordination.
 * Translates common Elite Dangerous squadron timezone abbreviations (`EST`, `CST`, `UTC`, `CET`, etc.)
 * or `UTC±H` offsets into live wall-clock readouts and operational shift tags.
 */

const TZ_OFFSETS_HOURS: Record<string, number> = {
  UTC: 0,
  GMT: 0,
  BST: 1,
  WET: 0,
  WEST: 1,
  CET: 1,
  CEST: 2,
  EET: 2,
  EEST: 3,
  AST: -4,
  EST: -5,
  EDT: -4,
  CST: -6,
  CDT: -5,
  MST: -7,
  MDT: -6,
  PST: -8,
  PDT: -7,
  AKST: -9,
  AKDT: -8,
  HST: -10,
  BRT: -3,
  IST: 5.5,
  SGT: 8,
  AWST: 8,
  JST: 9,
  KST: 9,
  ACST: 9.5,
  AEST: 10,
  AEDT: 11,
  NZST: 12,
  NZDT: 13,
};

export interface TimezoneClockInfo {
  label: string;
  offsetHours: number;
  localTime24: string;
  shift: "DAY" | "EVENING" | "NIGHT";
}

export function resolveTimezoneOffsetHours(tzRaw: string | null | undefined): number | null {
  if (!tzRaw) return null;
  const clean = tzRaw.trim().toUpperCase();
  if (!clean) return null;
  if (clean in TZ_OFFSETS_HOURS) {
    return TZ_OFFSETS_HOURS[clean];
  }
  const m = /^(?:UTC|GMT)\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?$/.exec(clean);
  if (m) {
    const sign = m[1] === "-" ? -1 : 1;
    const h = Number(m[2]);
    const mins = m[3] ? Number(m[3]) : 0;
    if (h <= 14 && mins < 60) {
      return sign * (h + mins / 60);
    }
  }
  return null;
}

export function formatTimezoneClock(
  tzRaw: string | null | undefined,
  nowMs = Date.now()
): TimezoneClockInfo | null {
  const offsetHours = resolveTimezoneOffsetHours(tzRaw);
  if (offsetHours === null) return null;
  const shifted = new Date(nowMs + offsetHours * 3_600_000);
  const hh = shifted.getUTCHours();
  const mm = shifted.getUTCMinutes();
  const localTime24 = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
  const shift: "DAY" | "EVENING" | "NIGHT" =
    hh >= 7 && hh < 17 ? "DAY" : hh >= 17 && hh < 23 ? "EVENING" : "NIGHT";
  return {
    label: tzRaw!.trim().toUpperCase(),
    offsetHours,
    localTime24,
    shift,
  };
}
