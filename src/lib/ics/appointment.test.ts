// @vitest-environment node
// The ICS is parsed back, not compared as a string: UID, SEQUENCE, UTC times, METHOD, folding,
// escaping and CRLF line ends.
import { appointmentIcs, type AppointmentIcsInput } from "./appointment";
import { parseLine, summarizeIcs, unescapeText, unfold } from "./parse";

const base: AppointmentIcsInput = {
  bookingId: "8f2c1e4a-1b2c-4d3e-8f90-123456789abc",
  sequence: 0,
  method: "REQUEST",
  start: new Date("2026-12-22T20:15:00Z"),
  end: new Date("2026-12-22T21:15:00Z"),
  summary: "Women's cut and style at Juniper Row Salon",
  description: "With Priya.\nManage or cancel: http://localhost:3200/b/juniper-row/m/abc",
  location: "2213 Pennant Street, Austin, TX 78702",
  organizer: { name: "Juniper Row Salon", email: "hello@juniperrow.example.com" },
  attendee: { name: "Lena Ortiz", email: "lena.ortiz4@example.com" },
  stamp: new Date("2026-12-20T18:00:00Z"),
};

const props = (ics: string) => unfold(ics).map(parseLine);
const value = (ics: string, name: string) => props(ics).find((p) => p.name === name);

describe("appointment.ics", () => {
  it("has the booking's UID, its SEQUENCE, UTC times and METHOD:REQUEST", () => {
    const ics = appointmentIcs(base);
    expect(summarizeIcs(ics)).toEqual({
      method: "REQUEST",
      uid: "8f2c1e4a-1b2c-4d3e-8f90-123456789abc@slatehour",
      sequence: 0,
      start: base.start,
      end: base.end,
      location: base.location,
      summary: base.summary,
      status: "CONFIRMED",
    });
    expect(value(ics, "DTSTART")!.value).toBe("20261222T201500Z");
    expect(value(ics, "DTEND")!.value).toBe("20261222T211500Z");
    expect(value(ics, "DTSTAMP")!.value).toBe("20261220T180000Z");
    expect(value(ics, "ORGANIZER")).toEqual({
      name: "ORGANIZER",
      params: { CN: "Juniper Row Salon" },
      value: "MAILTO:hello@juniperrow.example.com",
    });
    expect(unescapeText(value(ics, "DESCRIPTION")!.value)).toBe(base.description);
  });

  it("keeps the UID and raises SEQUENCE on a change; a cancel is METHOD:CANCEL", () => {
    const changed = summarizeIcs(appointmentIcs({ ...base, sequence: 1 }));
    expect(changed).toMatchObject({ uid: summarizeIcs(appointmentIcs(base)).uid, sequence: 1 });
    const canceled = appointmentIcs({ ...base, sequence: 2, method: "CANCEL" });
    expect(summarizeIcs(canceled)).toMatchObject({
      method: "CANCEL",
      sequence: 2,
      status: "CANCELLED",
    });
    expect(value(canceled, "ATTENDEE")!.params.PARTSTAT).toBe("DECLINED");
  });

  it("ends every line with CRLF and folds lines at 75 octets, even mid-character", () => {
    const long = { ...base, description: `Ünïcödé ${"é".repeat(120)} end` };
    const ics = appointmentIcs(long);
    expect(ics.endsWith("\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    for (const line of ics.split("\r\n")) {
      expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(75);
    }
    // Unfolding gives the text back exactly: no character was split.
    expect(unescapeText(value(ics, "DESCRIPTION")!.value)).toBe(long.description);
  });

  it("escapes commas, semicolons, backslashes and new lines in text, and quotes in names", () => {
    const tricky = {
      ...base,
      summary: "Cut; color, and \\ more",
      location: "Suite 4, Floor 2; rear door",
      description: "Line one\nLine two\r\nLine three",
      attendee: { name: 'Lena "Lee" Ortiz', email: "lena.ortiz4@example.com" },
    };
    const ics = appointmentIcs(tricky);
    expect(value(ics, "SUMMARY")!.value).toBe(String.raw`Cut\; color\, and \\ more`);
    expect(summarizeIcs(ics).location).toBe(tricky.location);
    expect(unescapeText(value(ics, "DESCRIPTION")!.value)).toBe("Line one\nLine two\nLine three");
    expect(value(ics, "ATTENDEE")!.params.CN).toBe("Lena ^'Lee^' Ortiz");
    // Exactly one VEVENT, nothing injected by the text.
    expect(
      props(ics)
        .filter((p) => p.name === "BEGIN")
        .map((p) => p.value),
    ).toEqual(["VCALENDAR", "VEVENT"]);
  });

  it("gives the same bytes for the same input", () => {
    expect(appointmentIcs(base)).toBe(appointmentIcs({ ...base }));
  });
});
