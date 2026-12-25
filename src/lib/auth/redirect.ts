// Where to go after signing in: only a path on this site. Anything else, including
// protocol-relative (//evil.example), backslash tricks (/\evil.example), absolute and
// javascript: URLs, encoded or not, falls back to /dashboard.

export const AFTER_SIGN_IN = "/dashboard";

export function safeNextPath(input: unknown): string {
  if (typeof input !== "string" || input.length === 0 || input.length > 512) return AFTER_SIGN_IN;
  let value = input;
  // Decode repeatedly (up to 3 times), so %2F%2Fevil and its double-encoded form are caught.
  for (let i = 0; i < 3; i += 1) {
    try {
      const decoded = decodeURIComponent(value);
      if (decoded === value) break;
      value = decoded;
    } catch {
      return AFTER_SIGN_IN;
    }
  }
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return AFTER_SIGN_IN;
  if (!value.startsWith("/") || value.startsWith("//")) return AFTER_SIGN_IN;
  // Resolve against a throwaway origin: the result must stay on it.
  const base = "http://same-site.invalid";
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    return AFTER_SIGN_IN;
  }
  if (url.origin !== base) return AFTER_SIGN_IN;
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * The same path, unless it's the dashboard of another of these businesses. A visitor sent to sign
 * in from the salon's dashboard may pick the clinic's owner: they land on the clinic, not a 404.
 */
export function nextForBusiness(next: string, slug: string, others: readonly string[]): string {
  const asked = /^\/dashboard\/([^/?#]+)/.exec(next)?.[1];
  return asked !== undefined && asked !== slug && others.includes(asked) ? AFTER_SIGN_IN : next;
}
