import { fireEvent, render, screen, within } from "@testing-library/react";

const nav = vi.hoisted(() => ({ pathname: "/dashboard/juniper-row/calendar" }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ replace: () => {}, refresh: () => {} }),
}));

const { DashboardShell } = await import("./shell");

const juniper = {
  tenantId: "t1",
  tenantSlug: "juniper-row",
  tenantName: "Juniper Row Salon",
  role: "owner" as const,
  staffId: "s1",
};
const stonecrop = {
  ...juniper,
  tenantId: "t2",
  tenantSlug: "stonecrop",
  tenantName: "Stonecrop Physical Therapy",
};

function shell(over: Partial<Parameters<typeof DashboardShell>[0]> = {}) {
  return render(
    <DashboardShell
      base="/dashboard/juniper-row"
      tenantName="Juniper Row Salon"
      memberRole="owner"
      userLabel="Dana"
      memberships={[juniper]}
      currentSlug="juniper-row"
      outboxCount={4}
      {...over}
    >
      <main>Page</main>
    </DashboardShell>,
  );
}

describe("DashboardShell", () => {
  it("marks the current section and puts the outbox, with today's count, below the rule", () => {
    shell();
    const rail = within(screen.getByRole("complementary", { name: "Business and sections" }));
    expect(rail.getByRole("link", { name: "Calendar" }).getAttribute("aria-current")).toBe("page");
    expect(rail.getByRole("link", { name: "Today" }).getAttribute("aria-current")).toBeNull();
    const outbox = rail.getByRole("link", { name: /Outbox/ });
    expect(outbox.getAttribute("href")).toBe("/dashboard/juniper-row/outbox");
    expect(outbox.textContent).toBe("Outbox4 today");
  });

  it("shows no outbox count outside demo mode", () => {
    shell({ outboxCount: null });
    const rail = within(screen.getByRole("complementary", { name: "Business and sections" }));
    expect(rail.getByRole("link", { name: "Outbox" }).textContent).toBe("Outbox");
  });

  it("has no switcher for one business, and one with both for two", () => {
    shell();
    expect(screen.queryByText("Switch business")).toBeNull();
    shell({ memberships: [juniper, stonecrop] });
    const switchers = screen.getAllByText("Switch business");
    expect(switchers.length).toBeGreaterThan(0);
    const links = screen.getAllByRole("link", { name: /Stonecrop Physical Therapy/, hidden: true });
    expect(links[0]!.getAttribute("href")).toBe("/dashboard/stonecrop");
  });

  it("staff don't see Stats, Billing or Settings", () => {
    shell({ memberRole: "staff" });
    const rail = within(screen.getByRole("complementary", { name: "Business and sections" }));
    for (const name of ["Stats", "Billing", "Settings"]) {
      expect(rail.queryByRole("link", { name })).toBeNull();
    }
    expect(rail.getByText("Dana, staff")).toBeTruthy();
  });

  it("puts four tabs and More on a phone; More holds the rest and the outbox", () => {
    nav.pathname = "/dashboard/juniper-row/stats";
    shell();
    const tabs = screen.getAllByRole("navigation", { name: "Dashboard" })[1]!;
    const links = within(tabs)
      .getAllByRole("link")
      .map((a) => a.textContent);
    expect(links).toEqual(["Today", "Calendar", "Bookings", "Clients"]);
    const more = within(tabs).getByRole("button", { name: "More" });
    expect(more.getAttribute("aria-current")).toBe("page");
    fireEvent.click(more);
    const sheet = screen.getByRole("dialog", { name: "More" });
    expect(
      within(sheet)
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual(["Services", "Staff", "Hours", "Stats", "Billing", "Settings", "Outbox4 today"]);
  });
});
