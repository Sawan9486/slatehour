// Sets the Content-Security-Policy, and nothing else: no rewrites, no redirects, no sign-in
// checks (each page and action checks access itself). Next reads the nonce from the request's
// own copy of the header and puts it on its scripts.
import { NextResponse, type NextRequest } from "next/server";
import { contentSecurityPolicy, needsNonce } from "@/lib/security/csp";

export function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const nonce = needsNonce(path) ? btoa(crypto.randomUUID()) : null;
  const policy = contentSecurityPolicy({
    path,
    nonce,
    dev: process.env.NODE_ENV === "development",
    https: (process.env.NEXT_PUBLIC_APP_URL ?? "").startsWith("https:"),
  });
  const headers = new Headers(request.headers);
  headers.set("content-security-policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("content-security-policy", policy);
  return response;
}

export const config = {
  // Pages only. API answers and pictures aren't documents, and an upload has its own policy.
  matcher: ["/((?!api/|_next/|b/[^/]+/media/|.*\\.(?:ico|png|txt|xml)$).*)"],
};
