/**
 * Plan 68 M68.1 — shared body-name prefix stripper for any active star system.
 *
 * Escapes regex metacharacters in `systemName`, strips a leading `<systemName>`
 * followed by optional whitespace (case-insensitively), and falls back to the
 * original `bodyName` if stripping would empty it or if `systemName` is blank.
 */
export function shortBodyLabel(
  bodyName: string,
  systemName?: string | null
): string {
  const sys = systemName?.trim();
  if (!sys) return bodyName;
  const escaped = sys.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const stripped = bodyName.replace(new RegExp(`^${escaped}\\s+`, "i"), "").trim();
  return stripped || bodyName;
}
