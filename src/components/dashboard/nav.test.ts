import { isCurrent, navFor, NAV, OUTBOX } from "./nav";

const item = (key: string) => [...NAV, OUTBOX].find((n) => n.key === key)!;

describe("dashboard nav", () => {
  it("owners see every section in the order DESIGN.md gives; staff lose the owner ones", () => {
    expect(navFor("owner").map((n) => n.label)).toEqual([
      "Today",
      "Calendar",
      "Bookings",
      "Clients",
      "Services",
      "Staff",
      "Hours",
      "Stats",
      "Billing",
      "Settings",
    ]);
    expect(navFor("staff").map((n) => n.label)).toEqual([
      "Today",
      "Calendar",
      "Bookings",
      "Clients",
      "Services",
      "Staff",
      "Hours",
    ]);
  });

  it("marks the current section, Today only on its own page", () => {
    const base = "/dashboard/juniper-row";
    expect(isCurrent(base, base, item("today"))).toBe(true);
    expect(isCurrent(`${base}/`, base, item("today"))).toBe(true);
    expect(isCurrent(`${base}/calendar`, base, item("today"))).toBe(false);
    expect(isCurrent(`${base}/bookings/abc`, base, item("bookings"))).toBe(true);
    expect(isCurrent(`${base}/bookingsx`, base, item("bookings"))).toBe(false);
    expect(isCurrent(`${base}/outbox`, base, OUTBOX)).toBe(true);
  });
});
