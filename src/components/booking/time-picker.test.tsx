import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { stripDays } from "@/lib/public/time-picker";
import { rememberTaken, takenStarts, TAKEN_TTL_MS } from "./taken-times";
import { TimePicker, type TimePickerProps } from "./time-picker";

const ZONE = "America/Chicago";
// Monday 21 Dec 2026, 8:00 AM in Chicago.
const NOW = new Date("2026-12-21T14:00:00Z");
const DANA = "00000000-0000-4000-8000-0000000000d1";
const TEO = "00000000-0000-4000-8000-0000000000e2";

const slot = (iso: string, staffId = DANA) => ({
  start: new Date(iso).toISOString(),
  staffId,
  staffName: staffId === DANA ? "Dana" : "Teo",
});

function props(overrides: Partial<TimePickerProps> = {}): TimePickerProps {
  return {
    slug: "juniper-row",
    serviceId: "11111111-1111-4111-8111-111111111111",
    tenantZone: ZONE,
    tenantZoneLabel: "Central Time (Austin)",
    staff: [
      { id: DANA, name: "Dana", initial: "D", credentials: null },
      { id: TEO, name: "Teo", initial: "T", credentials: null },
    ],
    staffWithoutTimes: [],
    days: stripDays(NOW, ZONE),
    initialSlots: [
      // Tuesday 22 Dec: 10:00 AM, 1:30 PM and 5:15 PM Chicago.
      slot("2026-12-22T16:00:00Z"),
      slot("2026-12-22T19:30:00Z", TEO),
      slot("2026-12-22T23:15:00Z"),
      // Wednesday 23 Dec: 11:00 AM.
      slot("2026-12-23T17:00:00Z"),
    ],
    ...overrides,
  };
}

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("TimePicker", () => {
  it("opens on the first day with times, grouped by part of day, names with date and zone", () => {
    render(<TimePicker {...props()} />);
    expect(screen.getByRole("heading", { name: "Tuesday, December 22" })).toBeTruthy();
    const morning = screen.getByRole("radiogroup", { name: "Morning" });
    expect(within(morning).getAllByRole("radio")).toHaveLength(1);
    expect(screen.getByRole("radiogroup", { name: "Afternoon" })).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "Evening" })).toBeTruthy();
    expect(
      screen.getByRole("radio", {
        name: "Tuesday, December 22, 1:30 PM Central Time (Austin), with Teo",
      }),
    ).toBeTruthy();
    // Monday (today) has no times: shown, but not choosable.
    const monday = screen.getByRole("radio", { name: "Monday, December 21, today, no times" });
    expect(monday.getAttribute("aria-disabled")).toBe("true");
  });

  it("links Continue to the details step with the start and the staff choice", async () => {
    const user = userEvent.setup();
    render(<TimePicker {...props()} />);
    expect(screen.queryAllByRole("link", { name: "Continue" })).toHaveLength(0);
    await user.click(screen.getByRole("radio", { name: /10:00 AM/ }));
    const links = screen.getAllByRole("link", { name: "Continue" });
    const url = new URL(links[0]!.getAttribute("href")!, "http://x");
    expect(url.pathname).toBe("/b/juniper-row/details");
    expect(url.searchParams.get("start")).toBe("2026-12-22T16:00:00.000Z");
    expect(url.searchParams.get("staffId")).toBe("any");
    expect(url.searchParams.has("tz")).toBe(false);
  });

  it("hides a time this tab was told was just taken, even if the answer still lists it", () => {
    rememberTaken({
      slug: "juniper-row",
      serviceId: props().serviceId,
      staffId: "any",
      start: "2026-12-22T16:00:00Z",
    });
    // The API writes starts with the zone's offset; the memory holds them in UTC.
    const offsetForm = props({
      initialSlots: [
        { start: "2026-12-22T10:00:00.000-06:00", staffId: DANA, staffName: "Dana" },
        slot("2026-12-22T19:30:00Z", TEO),
      ],
    });
    render(<TimePicker {...offsetForm} />);
    expect(screen.queryByRole("radio", { name: /10:00 AM/ })).toBeNull();
    expect(screen.getByRole("radio", { name: /1:30 PM/ })).toBeTruthy();
  });

  it("fetches one staff member's times from the availability API", async () => {
    const fetchMock = vi.fn(async (_url: string) =>
      Response.json({ timezone: ZONE, slots: [slot("2026-12-23T15:00:00Z", TEO)] }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(<TimePicker {...props()} />);
    await user.click(screen.getByRole("radio", { name: /^Teo/ }));
    await waitFor(() =>
      expect(screen.getByRole("heading", { name: "Wednesday, December 23" })).toBeTruthy(),
    );
    const url = new URL(String(fetchMock.mock.calls[0]![0]), "http://x");
    expect(url.pathname).toBe("/api/t/juniper-row/availability");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      serviceId: props().serviceId,
      staffId: TEO,
      from: "2026-12-21",
      to: "2027-01-03",
    });
    expect(screen.getByRole("radio", { name: /9:00 AM Central Time/ })).toBeTruthy();
  });

  it("keeps a time chosen in the same moment as a person, though their list writes it otherwise", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          timezone: ZONE,
          slots: [{ start: "2026-12-22T10:00:00.000-06:00", staffId: DANA, staffName: "Dana" }],
        }),
      ),
    );
    render(<TimePicker {...props()} />);
    // As the early taps are handed over: both before the person's times are there.
    act(() => {
      screen.getByRole("radio", { name: /^Dana/ }).click();
      screen.getByRole("radio", { name: /10:00 AM/ }).click();
    });
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: /10:00 AM/ }).getAttribute("aria-checked")).toBe(
        "true",
      ),
    );
    expect(screen.getAllByRole("link", { name: "Continue" })[0]!.getAttribute("href")).toContain(
      `staffId=${DANA}`,
    );
  });

  it("says so when the times can't be loaded", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 500 })),
    );
    const user = userEvent.setup();
    render(<TimePicker {...props()} />);
    await user.click(screen.getByRole("radio", { name: /^Teo/ }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/couldn't load the times/);
  });

  it("offers the visitor's own zone when it differs, and passes it on", async () => {
    const real = Intl.DateTimeFormat;
    vi.stubGlobal(
      "Intl",
      Object.assign({}, Intl, {
        DateTimeFormat: Object.assign(
          function (locale?: string, options?: Intl.DateTimeFormatOptions) {
            return new real(locale, options);
          },
          {
            prototype: real.prototype,
            supportedLocalesOf: real.supportedLocalesOf,
          },
        ),
      }),
    );
    const resolved = vi
      .spyOn(real.prototype, "resolvedOptions")
      .mockReturnValue({ timeZone: "Asia/Kolkata" } as Intl.ResolvedDateTimeFormatOptions);
    const user = userEvent.setup();
    render(<TimePicker {...props()} />);
    resolved.mockRestore();
    await user.click(await screen.findByRole("button", { name: "Show in India Standard Time?" }));
    // 10:00 AM Chicago is 9:30 PM in Kolkata, still Tuesday; 1:30 PM is already 1:00 AM on
    // Wednesday there, so it comes after, under its own date.
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Tuesday, December 22",
      "Wednesday, December 23",
    ]);
    expect(
      screen
        .getAllByRole("radio", { name: /India Standard Time/ })
        .map((r) => r.getAttribute("aria-label")),
    ).toEqual([
      "Tuesday, December 22, 9:30 PM India Standard Time, with Dana",
      "Wednesday, December 23, 1:00 AM India Standard Time, with Teo",
      "Wednesday, December 23, 4:45 AM India Standard Time, with Dana",
    ]);
    await user.click(screen.getByRole("radio", { name: /9:30 PM India Standard Time/ }));
    const url = new URL(
      screen.getAllByRole("link", { name: "Continue" })[0]!.getAttribute("href")!,
      "http://x",
    );
    expect(url.searchParams.get("tz")).toBe("Asia/Kolkata");
    expect(screen.getByText("Times in India Standard Time.")).toBeTruthy();
  });
});

describe("taken times", () => {
  it("expire after the TTL and match the staff choice or 'any'", () => {
    const base = { slug: "s", serviceId: "x", start: "2026-12-22T16:00:00.000Z" };
    rememberTaken({ ...base, staffId: "a" }, 1_000);
    expect(takenStarts("s", "x", "a", 2_000).size).toBe(1);
    expect(takenStarts("s", "x", "b", 2_000).size).toBe(0);
    expect(takenStarts("s", "x", "a", 1_000 + TAKEN_TTL_MS).size).toBe(0);
    rememberTaken({ ...base, staffId: "any" }, 1_000);
    expect(takenStarts("s", "x", "b", 2_000).size).toBe(1);
    sessionStorage.setItem("slatehour:taken", "{not json");
    expect(takenStarts("s", "x", "a", 2_000).size).toBe(0);
  });
});
