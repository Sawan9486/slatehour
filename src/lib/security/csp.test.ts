import { contentSecurityPolicy, needsNonce } from "./csp";

const of = (path: string, nonce: string | null = "abc") => {
  const rules = contentSecurityPolicy({ path, nonce }).split("; ");
  return Object.fromEntries(rules.map((r) => [r.split(" ")[0]!, r.split(" ").slice(1)]));
};

describe("contentSecurityPolicy", () => {
  it("runs only scripts with the nonce where visitors' words are shown", () => {
    for (const path of ["/b/juniper-row", "/dashboard/juniper-row/bookings", "/signin"]) {
      expect(needsNonce(path)).toBe(true);
      expect(of(path)["script-src"]).toEqual(["'self'", "'nonce-abc'"]);
    }
    for (const path of [
      "/",
      "/terms",
      "/styleguide",
      "/bookings",
      "/dashboards",
      "/b",
      "/signin/x",
    ]) {
      expect(needsNonce(path)).toBe(false);
    }
    expect(of("/", null)["script-src"]).toEqual(["'self'", "'unsafe-inline'"]);
  });

  it("lets Razorpay in only where its window opens", () => {
    for (const path of [
      "/b/juniper-row/pay/1",
      "/b/juniper-row/details",
      "/dashboard/juniper-row/billing",
    ]) {
      expect(contentSecurityPolicy({ path, nonce: "a" })).toContain(
        "https://checkout.razorpay.com",
      );
    }
    for (const path of [
      "/",
      "/b/juniper-row",
      "/b/juniper-row/m/token",
      "/b/pay/details-of-it",
      "/dashboard/juniper-row",
      "/dashboard/billing",
    ]) {
      expect(contentSecurityPolicy({ path, nonce: "a" })).not.toContain("razorpay");
    }
  });

  it("is never framed, never evaluates code, and allows no plugins or base tag", () => {
    const p = contentSecurityPolicy({ path: "/b/x/pay/1", nonce: "a", https: true });
    expect(p).toContain("frame-ancestors 'none'");
    expect(p).toContain("object-src 'none'");
    expect(p).toContain("base-uri 'none'");
    expect(p).toContain("upgrade-insecure-requests");
    expect(p).not.toContain("unsafe-eval");
    expect(contentSecurityPolicy({ path: "/", nonce: null, dev: true })).toContain("unsafe-eval");
  });
});
