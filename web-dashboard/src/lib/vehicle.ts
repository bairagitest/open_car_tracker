/**
 * Vehicle registration number helpers. Plates are stored upper-case with no spaces or hyphens,
 * so "od-02 ab 1234" and "OD02AB1234" are the same car.
 */

const MAX_LENGTH = 12;

/** Returns the normalized registration number, or null when empty or malformed. */
export function normalizeRegNo(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.toUpperCase().replace(/[\s-]+/g, "");
  if (!cleaned) return null;
  if (cleaned.length > MAX_LENGTH || !/^[A-Z0-9]+$/.test(cleaned)) return null;
  return cleaned;
}

/** Human-friendly form for dropdowns, e.g. OD02AB1234 -> OD02 AB 1234 (Indian format) when it fits. */
export function formatRegNo(regNo: string): string {
  const m = regNo.match(/^([A-Z]{2})(\d{2})([A-Z]{1,3})(\d{4})$/);
  return m ? `${m[1]} ${m[2]} ${m[3]} ${m[4]}` : regNo;
}
