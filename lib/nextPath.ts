const MAX_NEXT_PATH_LENGTH = 2048;

/**
 * Returns `value` only when it is a same-origin relative path such as `/home?tab=1`.
 * Guards post-login `?next=` redirects against open redirects.
 */
export function safeNextPath(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_NEXT_PATH_LENGTH) {
    return null;
  }

  // Must start with a single "/" and not "//" or "/\" (browsers treat both as protocol-relative).
  if (value[0] !== "/" || value[1] === "/" || value[1] === "\\") {
    return null;
  }

  // Control characters (including tab/newline, which URL parsers strip) and backslashes anywhere.
  if (/[\u0000-\u001f\u007f\\]/.test(value)) {
    return null;
  }

  try {
    const base = "http://same-origin.invalid";
    const url = new URL(value, base);

    if (url.origin !== base) {
      return null;
    }
  } catch {
    return null;
  }

  return value;
}
