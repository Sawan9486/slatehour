// @vitest-environment node
import { parseUsPhone } from "@/lib/phone";
import { NOTE_MAX, parseDetails, parseSlotChoice } from "./booking-form";

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const good = {
  firstName: " Lena ",
  lastName: "Ortiz",
  email: "Lena.Ortiz4@Example.com",
  phone: "(512) 555-0142",
  note: "Window seat if possible.",
};

describe("parseDetails", () => {
  it("trims, lower-cases the email and stores the phone as +1 and 10 digits", () => {
    expect(parseDetails(form(good))).toEqual({
      ok: true,
      details: {
        firstName: "Lena",
        lastName: "Ortiz",
        email: "lena.ortiz4@example.com",
        phone: "+15125550142",
        note: "Window seat if possible.",
      },
    });
  });

  it("reads only its own fields: a price, status, end time or tenant sent along is ignored", () => {
    const r = parseDetails(
      form({
        ...good,
        priceCents: "1",
        depositCents: "0",
        durationMin: "5",
        endAt: "2026-01-01T00:00:00Z",
        status: "completed",
        tenantId: "00000000-0000-4000-8000-000000000000",
      }),
    );
    expect(r.ok && Object.keys(r.details).sort()).toEqual([
      "email",
      "firstName",
      "lastName",
      "note",
      "phone",
    ]);
  });

  it("names every problem in plain English", () => {
    const r = parseDetails(
      form({
        firstName: "",
        lastName: " ",
        email: "lena@",
        phone: "555-0142",
        note: "x".repeat(NOTE_MAX + 1),
      }),
    );
    expect(r).toEqual({
      ok: false,
      fieldErrors: {
        firstName: "Enter your first name.",
        lastName: "Enter your last name.",
        email: "Enter an email address like name@example.com.",
        phone: "Enter a US phone number with 10 digits, like (512) 555-0142, or leave it empty.",
        note: "Keep the note to 280 characters or fewer.",
      },
    });
    const empty = parseDetails(form({ firstName: "A".repeat(61), lastName: "B".repeat(61) }));
    expect(empty.ok || empty.fieldErrors).toMatchObject({
      firstName: "Keep your first name to 60 characters or fewer.",
      lastName: "Keep your last name to 60 characters or fewer.",
      email: "Enter your email address.",
    });
  });

  it("allows an empty phone and note, and counts a note's characters, not bytes", () => {
    const r = parseDetails(form({ ...good, phone: "", note: "é".repeat(NOTE_MAX) }));
    expect(r.ok && r.details.phone).toBeNull();
    expect(r.ok).toBe(true);
    expect(parseDetails(form({ ...good, note: "  " })).ok && true).toBe(true);
  });
});

describe("parseUsPhone", () => {
  it.each([
    ["512-555-0142", "+15125550142"],
    ["512.555.0142", "+15125550142"],
    ["+1 (503) 555 0188", "+15035550188"],
    ["15035550188", "+15035550188"],
    ["555-0142", null],
    ["(012) 555-0142", null],
    ["512 155 0142", null],
    ["512-555-0142 ext 4", null],
    ["+44 20 7946 0958", null],
  ])("%s → %s", (input, out) => expect(parseUsPhone(input)).toBe(out));
});

describe("parseSlotChoice", () => {
  const slot = {
    serviceId: "11111111-1111-4111-8111-111111111111",
    staffId: "any",
    start: "2026-12-22T16:00:00.000Z",
  };
  it("accepts the picker's fields and a real time zone", () => {
    expect(parseSlotChoice(form({ ...slot, tz: "America/Los_Angeles" }))).toEqual({
      ...slot,
      start: new Date(slot.start),
      tz: "America/Los_Angeles",
    });
  });
  it("drops a made-up zone, and refuses a malformed slot", () => {
    expect(parseSlotChoice(form({ ...slot, tz: "Mars/Olympus" }))?.tz).toBeUndefined();
    expect(parseSlotChoice(form({ ...slot, start: "tomorrow" }))).toBeNull();
    expect(parseSlotChoice(form({ ...slot, staffId: "dana" }))).toBeNull();
    expect(parseSlotChoice(form({ ...slot, serviceId: "x" }))).toBeNull();
  });
});
