// The Content-Security-Policy of every page (ARCHITECTURE section 8). Pure: src/proxy.ts makes the
// one-time code (nonce) and sets the header.
//
// Pages that show what people typed (booking pages, dashboard, sign-in) run only scripts that
// carry this request's nonce. Next adds it to its own. The few pages made at build time (home,
// terms, privacy, styleguide) can't have a nonce, so they allow inline scripts; they show nothing
// a visitor can write.
//
// Razorpay's hosts are allowed only where its window opens: paying a deposit and billing. The
// details page is included because the pay page is reached from it without a new document.

const CHECKOUT = [/^\/b\/[^/]+\/(details|pay)(\/|$)/, /^\/dashboard\/[^/]+\/billing(\/|$)/];
/** Every address under these is made per request, unknown ones too ([...rest]/page.tsx). */
const WITH_NONCE = /^\/(b|dashboard)\/[^/]|^\/(dashboard|signin)\/?$/;

export const needsNonce = (path: string) => WITH_NONCE.test(path);

export function contentSecurityPolicy(input: {
  path: string;
  /** Null for a page made at build time. */
  nonce: string | null;
  /** `next dev` evaluates code and talks to its own socket. */
  dev?: boolean;
  /** Served over https: anything asked for over http is upgraded. */
  https?: boolean;
}): string {
  const razorpay = CHECKOUT.some((re) => re.test(input.path));
  const add = (on: boolean, ...values: string[]) => (on ? values : []);
  const rules: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": [
      "'self'",
      input.nonce ? `'nonce-${input.nonce}'` : "'unsafe-inline'",
      ...add(razorpay, "https://checkout.razorpay.com"),
      ...add(input.dev === true, "'unsafe-eval'"),
    ],
    // Positions and the tenant's accent are style attributes, which a nonce can't cover.
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", ...add(razorpay, "https://*.razorpay.com")],
    "font-src": ["'self'"],
    "connect-src": [
      "'self'",
      ...add(razorpay, "https://api.razorpay.com", "https://lumberjack.razorpay.com"),
      ...add(input.dev === true, "ws:"),
    ],
    "frame-src": razorpay
      ? ["https://api.razorpay.com", "https://checkout.razorpay.com"]
      : ["'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'none'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  const out = Object.entries(rules).map(([k, v]) => `${k} ${v.join(" ")}`);
  if (input.https) out.push("upgrade-insecure-requests");
  return out.join("; ");
}
