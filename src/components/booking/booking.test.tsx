import { hasName, text } from "../../../tests/dom";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { AppointmentCard } from "./appointment-card";
import { DateStrip, type StripDay } from "./date-strip";
import { PolicyCard } from "./policy-card";
import { ServiceRow } from "./service-row";
import { JUST_TAKEN_MS, SlotGrid } from "./slot-grid";
import { StaffChooser } from "./staff-chooser";

const days: StripDay[] = [
  {
    iso: "2026-05-11",
    weekday: "Mon",
    weekdayLong: "Monday",
    day: 11,
    monthLong: "May",
    state: "past",
  },
  {
    iso: "2026-05-12",
    weekday: "Tue",
    weekdayLong: "Tuesday",
    day: 12,
    monthLong: "May",
    state: "open",
    today: true,
  },
  {
    iso: "2026-05-13",
    weekday: "Wed",
    weekdayLong: "Wednesday",
    day: 13,
    monthLong: "May",
    state: "open",
  },
  {
    iso: "2026-05-17",
    weekday: "Sun",
    weekdayLong: "Sunday",
    day: 17,
    monthLong: "May",
    state: "no-times",
  },
  {
    iso: "2026-05-19",
    weekday: "Tue",
    weekdayLong: "Tuesday",
    day: 19,
    monthLong: "May",
    state: "open",
  },
];

function Strip() {
  const [value, setValue] = useState("2026-05-12");
  return <DateStrip days={days} value={value} onChange={setValue} />;
}

describe("DateStrip", () => {
  it("is a radiogroup that names today, past and no-times days", () => {
    render(<Strip />);
    const group = screen.getByRole("radiogroup", { name: "Choose a day" });
    expect(
      hasName(within(group).getByRole("radio", { checked: true }), "Tuesday, May 12, today"),
    ).toBe(true);
    expect(
      within(group)
        .getByRole("radio", { name: "Sunday, May 17, no times" })
        .getAttribute("aria-disabled"),
    ).toBe("true");
    expect(
      within(group)
        .getByRole("radio", { name: "Monday, May 11, past" })
        .getAttribute("aria-disabled"),
    ).toBe("true");
  });

  it("has one tab stop and arrow keys skip days without times", async () => {
    render(<Strip />);
    const radios = screen.getAllByRole("radio");
    expect(radios.filter((r) => r.tabIndex === 0)).toHaveLength(1);
    await userEvent.tab();
    expect(hasName(document.activeElement, "Tuesday, May 12, today")).toBe(true);
    await userEvent.keyboard("{ArrowRight}{ArrowRight}");
    expect(hasName(screen.getByRole("radio", { checked: true }), "Tuesday, May 19")).toBe(true);
    await userEvent.keyboard("{ArrowRight}");
    expect(hasName(screen.getByRole("radio", { checked: true }), "Tuesday, May 12, today")).toBe(
      true,
    );
    await userEvent.keyboard("{End}");
    expect(hasName(document.activeElement, "Tuesday, May 19")).toBe(true);
    await userEvent.click(screen.getByRole("radio", { name: "Sunday, May 17, no times" }));
    expect(hasName(screen.getByRole("radio", { checked: true }), "Tuesday, May 19")).toBe(true);
  });
});

const slots = [
  { time: "10:00", label: "10:00 AM", staffInitial: "D", staffName: "Dana" },
  { time: "10:30", label: "10:30 AM", staffInitial: "P", staffName: "Priya" },
  { time: "13:45", label: "1:45 PM", staffInitial: "D", staffName: "Dana" },
  { time: "17:15", label: "5:15 PM", staffInitial: "T", staffName: "Teo" },
];

function Grid({ justTaken = [] as string[] }) {
  const [value, setValue] = useState<string | undefined>();
  return (
    <SlotGrid
      idPrefix="t"
      slots={slots}
      dateLabel="Thursday, May 14"
      zoneLabel="Central Time"
      value={value}
      onChange={setValue}
      showStaff
      justTaken={justTaken}
    />
  );
}

describe("SlotGrid", () => {
  it("groups by part of day, with the full date, zone and staff in each name", () => {
    render(<Grid />);
    for (const part of ["Morning", "Afternoon", "Evening"]) {
      expect(screen.getByRole("radiogroup", { name: part })).toBeTruthy();
    }
    expect(
      screen.getByRole("radio", { name: "Thursday, May 14, 10:30 AM Central Time, with Priya" }),
    ).toBeTruthy();
  });

  it("selects with arrow keys inside a group", async () => {
    render(<Grid />);
    await userEvent.tab();
    await userEvent.keyboard("{ArrowRight}");
    expect(hasName(screen.getByRole("radio", { checked: true }), /10:30 AM/)).toBe(true);
  });

  it("strikes a just-taken slot, then removes it after 2 seconds", () => {
    vi.useFakeTimers();
    try {
      render(<Grid justTaken={["10:30"]} />);
      const taken = screen.getByRole("radio", { name: /10:30 AM.*just booked by someone else/ });
      expect(taken.getAttribute("aria-disabled")).toBe("true");
      act(() => vi.advanceTimersByTime(JUST_TAKEN_MS));
      expect(screen.queryByRole("radio", { name: /10:30 AM/ })).toBeNull();
      expect(screen.getAllByRole("radio")).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("StaffChooser", () => {
  it("offers anyone plus monogram tiles, skipping disabled staff", async () => {
    render(
      <StaffChooser
        staff={[
          { id: "dana", name: "Dana", initial: "D" },
          { id: "priya", name: "Priya", initial: "P", disabled: true },
          { id: "teo", name: "Teo", initial: "T" },
        ]}
      />,
    );
    const group = screen.getByRole("radiogroup", { name: "Who would you like to see?" });
    expect(text(within(group).getByRole("radio", { checked: true }))).toContain("Anyone available");
    await userEvent.tab();
    await userEvent.keyboard("{ArrowRight}{ArrowRight}");
    expect(text(within(group).getByRole("radio", { checked: true }))).toContain("Teo");
  });
});

describe("ServiceRow", () => {
  it("links with price and deposit, marks selected, and shows unavailable", () => {
    render(
      <>
        <ServiceRow
          name="Balayage"
          durationMin={180}
          priceCents={24500}
          depositCents={6000}
          href="/b/juniper-row/book/x"
          selected
        />
        <ServiceRow
          name="Express facial"
          durationMin={50}
          priceCents={7500}
          unavailable="No staff this week"
        />
      </>,
    );
    const link = screen.getByRole("link", { name: /Balayage.*\$245.*Deposit \$60 at booking/ });
    expect(link.getAttribute("aria-current")).toBe("true");
    expect(screen.queryByRole("link", { name: /Express facial/ })).toBeNull();
    expect(screen.getByText("No staff this week")).toBeTruthy();
  });
});

describe("PolicyCard", () => {
  it("shows the window warning and a phone link inside the window", () => {
    render(
      <PolicyCard
        policyLine="Give us a call."
        windowHours={24}
        phone="(512) 555-0147"
        insideWindow={{ startsIn: "19 hours" }}
      />,
    );
    expect(screen.getByText(/inside the 24-hour window/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "(512) 555-0147" }).getAttribute("href")).toBe(
      "tel:5125550147",
    );
  });
});

describe("AppointmentCard", () => {
  const base = {
    tenantName: "Juniper Row Salon",
    dateLabel: "Thursday, May 14",
    timeLabel: "10:30 AM",
    zoneLabel: "Central Time",
    serviceName: "Single-process color",
    staffName: "Marisol",
    address: "2213 Pennant Street, Austin, TX 78702",
    depositCents: 3000,
    holdUntil: "10:42 AM",
  };

  it("confirmed: calendar, manage and email links", () => {
    render(<AppointmentCard state="confirmed" {...base} />);
    expect(screen.getByRole("article", { name: "Appointment at Juniper Row Salon" })).toBeTruthy();
    for (const name of ["Add to calendar", "Manage booking", "See the confirmation email"]) {
      expect(screen.getByRole("link", { name })).toBeTruthy();
    }
  });

  it("pending payment: hold time, deposit and the demo card line", () => {
    render(<AppointmentCard state="pending_payment" {...base} />);
    expect(screen.getByText("We're holding this time until 10:42 AM.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Pay $30 deposit" })).toBeTruthy();
    expect(screen.getByText(/Demo: no real payments/)).toBeTruthy();
  });

  it("canceled: says so in text, not only with the stamp", () => {
    render(<AppointmentCard state="canceled" {...base} />);
    expect(screen.getByText("This appointment is canceled.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Book another time" })).toBeTruthy();
  });
});
