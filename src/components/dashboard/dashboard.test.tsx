import { render, screen } from "@testing-library/react";
import { BookingPanelBody } from "./booking-panel-body";
import { DayCalendar } from "./day-calendar";
import { StatFigure, StatRow } from "./stat-figure";

describe("DayCalendar", () => {
  it("names each booking block in reading order with time, client, service, staff and status", () => {
    render(
      <DayCalendar
        dayLabel="Tuesday, May 12, 2026"
        startHour={10}
        endHour={12}
        now="10:20"
        columns={[
          {
            id: "dana",
            name: "Dana",
            working: [{ start: "10:00", end: "12:00" }],
            breaks: [{ start: "11:30", end: "12:00", label: "Lunch" }],
            bookings: [
              {
                id: "b1",
                start: "10:00",
                end: "11:00",
                client: "Lena Ortiz",
                service: "Women's cut and style",
                status: "confirmed",
                bufferAfterMin: 10,
              },
            ],
          },
        ]}
        selectedId="b1"
      />,
    );
    const block = screen.getByRole("button", {
      name: "10:00 AM to 11:00 AM, Lena Ortiz, Women's cut and style, with Dana, Confirmed",
    });
    expect(block.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Current time 10:20 AM")).toBeTruthy();
    expect(screen.getByText("Lunch").textContent).toBe("Lunch, 11:30 AM to 12:00 PM");
  });
});

describe("StatFigure", () => {
  it("shows the value and the change in words for each state", () => {
    render(
      <StatRow>
        <StatFigure
          label="Bookings"
          value="17"
          change={{ direction: "up", text: "3 more than February" }}
        />
        <StatFigure
          label="Revenue"
          value="$1,300"
          change={{ direction: "down", text: "$85 less" }}
        />
        <StatFigure label="No-show rate" value="11.8%" change={{ direction: "flat" }} />
        <StatFigure label="Deposits" value={null} change={{ direction: "none" }} />
      </StatRow>,
    );
    expect(screen.getByRole("img", { name: "Up" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Down" })).toBeTruthy();
    expect(screen.getByText("Same as the previous period")).toBeTruthy();
    expect(screen.getByText("No data")).toBeTruthy();
  });
});

describe("BookingPanelBody", () => {
  it("lists actions, and a status while loading", () => {
    const { rerender } = render(<BookingPanelBody loading />);
    expect(screen.getByRole("status", { name: "Loading booking" })).toBeTruthy();
    rerender(
      <BookingPanelBody
        booking={{
          client: "Lena Ortiz",
          email: "lena.ortiz4@example.com",
          service: "Cut",
          staff: "Dana",
          when: "Tue",
          status: "confirmed",
          deposit: "paid",
        }}
      />,
    );
    for (const name of ["Mark completed", "No-show", "Cancel booking", "Open full record"]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
  });
});
