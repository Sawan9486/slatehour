import { render, screen } from "@testing-library/react";

const flags = vi.hoisted(() => ({ demo: true, magic: true }));
const state = vi.hoisted(() => ({
  me: null as null | {
    user: { id: string; email: string; name: string | null };
    memberships: {
      tenantId: string;
      tenantSlug: string;
      tenantName: string;
      role: "owner" | "staff";
      staffId: string | null;
    }[];
  },
}));

// A server part that reads the request; tests/e2e/early-taps.spec.ts covers it.
vi.mock("@/components/early/early-taps", () => ({ EarlyTaps: () => null }));
vi.mock("@/env", () => ({ env: { DEMO_MODE: false } }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  useRouter: () => ({ replace: () => {}, refresh: () => {} }),
}));
vi.mock("@/lib/auth/server", () => ({
  demoEnabled: () => flags.demo,
  magicLinkEnabled: () => flags.magic,
  currentMemberships: async () => state.me,
  requireRole: async (tenantId: string) => {
    const m = state.me?.memberships.find((x) => x.tenantId === tenantId);
    if (!m) throw new Error("unexpected");
    return { user: state.me!.user, ...m };
  },
}));

const { default: SignInPage } = await import("./signin/page");
const { default: DashboardPage } = await import("./dashboard/page");

const signIn = async (params: Record<string, string> = {}) =>
  render(await SignInPage({ searchParams: Promise.resolve(params) }));

describe("/signin", () => {
  beforeEach(() => {
    flags.demo = true;
    flags.magic = true;
  });

  it("shows three ruled demo rows and the email form when both are on", async () => {
    await signIn();
    expect(screen.getByRole("heading", { level: 1, name: "Sign in to Slatehour" })).toBeTruthy();
    const rows = screen.getAllByRole("button", { name: /^Sign in as / });
    expect(rows.map((r) => r.textContent)).toEqual([
      "Sign in as Dana (owner, Juniper Row)",
      "Sign in as Marisol (staff, Juniper Row)",
      "Sign in as Hannah (owner, Stonecrop)",
    ]);
    expect(screen.getByLabelText(/Email/)).toBeTruthy();
  });

  it("has no demo buttons when DEMO_MODE is off", async () => {
    flags.demo = false;
    await signIn();
    expect(screen.queryAllByRole("button", { name: /Sign in as/ })).toHaveLength(0);
    expect(screen.queryByText(/Try the demo/)).toBeNull();
  });

  it("hides the email form without Resend", async () => {
    flags.magic = false;
    await signIn();
    expect(screen.queryByLabelText(/Email/)).toBeNull();
    expect(screen.queryByRole("button", { name: /sign-in link/ })).toBeNull();
  });

  it("says plainly when nothing is available", async () => {
    flags.demo = false;
    flags.magic = false;
    await signIn();
    expect(screen.getByText(/Sign-in isn't available here/)).toBeTruthy();
  });

  it("explains a failed link", async () => {
    await signIn({ error: "INVALID_TOKEN" });
    expect(screen.getByText(/expired or was already used/).getAttribute("role")).toBe("alert");
  });
});

describe("/dashboard", () => {
  it("sends a signed-out visitor to /signin", async () => {
    state.me = null;
    await expect(DashboardPage()).rejects.toThrow("REDIRECT /signin?next=/dashboard");
  });

  it("shows a plain page with no data for a user without a business", async () => {
    state.me = { user: { id: "u", email: "x@example.com", name: "X" }, memberships: [] };
    render(await DashboardPage());
    expect(screen.getByRole("heading", { name: "No business yet" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Juniper|Stonecrop|Owner|Staff/);
  });

  it("goes to the first business's dashboard", async () => {
    state.me = {
      user: { id: "u", email: "owner@example.com", name: "Dana" },
      memberships: [
        {
          tenantId: "t",
          tenantSlug: "juniper-row",
          tenantName: "Juniper Row Salon",
          role: "owner",
          staffId: "s",
        },
      ],
    };
    await expect(DashboardPage()).rejects.toThrow("REDIRECT /dashboard/juniper-row");
  });
});
