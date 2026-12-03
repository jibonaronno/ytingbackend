const ZONE_DESIGNATOR = /(?:Z|[+-]\d{2}(?::?\d{2})?)$/i;

/**
 * Parses a timestamp read from the database. The original tables use TIMESTAMP
 * (without time zone) and store UTC, but Supabase returns those values without
 * an offset, which JavaScript would read as local time. Values without a zone
 * designator are therefore treated as UTC.
 */
export function parseDbTimestamp(value: string | null | undefined): Date | null {
  if (typeof value !== "string" || !value.trim()) {
    return null;
  }

  let normalized = value.trim().replace(" ", "T");

  if (/^\d{4}-\d{2}-\d{2}T/.test(normalized)) {
    // Postgres returns microseconds and may use short offsets like "+00"; JavaScript expects milliseconds and "+00:00".
    normalized = normalized.replace(/(\.\d{3})\d+/, "$1");

    if (!ZONE_DESIGNATOR.test(normalized)) {
      normalized = `${normalized}Z`;
    } else {
      normalized = normalized.replace(/([+-]\d{2}):?(\d{2})?$/, (_, hours: string, minutes?: string) => `${hours}:${minutes ?? "00"}`);
    }
  }

  const date = new Date(normalized);

  return Number.isNaN(date.getTime()) ? null : date;
}
