// The details form (PRD F6.4) at the server boundary. Only the fields named here are read from
// the submitted form; anything else a client sends (a price, duration, end time, status or
// tenant) is never looked at: those come from the database and the URL's slug.

import { z } from "zod";
import { parseUsPhone } from "@/lib/phone";

export const NOTE_MAX = 280;
export const NAME_MAX = 60;

export const FIELDS = ["firstName", "lastName", "email", "phone", "note"] as const;
export type FieldName = (typeof FIELDS)[number];

const text = (v: FormDataEntryValue | null) => (typeof v === "string" ? v : "");
const trimmed = (v: FormDataEntryValue | null) => text(v).trim();

function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return zone.includes("/") || zone === "UTC";
  } catch {
    return false;
  }
}

/** Where the booking goes: from the time picker's URL, re-sent as hidden fields. */
export const slotChoice = z.object({
  serviceId: z.uuid(),
  staffId: z.union([z.literal("any"), z.uuid()]),
  start: z.iso.datetime({ offset: true }).transform((s) => new Date(s)),
  tz: z.string().max(64).refine(isTimeZone).optional().catch(undefined),
});
export type SlotChoice = z.output<typeof slotChoice>;

export type Details = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  note: string | null;
};

export type DetailsResult =
  { ok: true; details: Details } | { ok: false; fieldErrors: Partial<Record<FieldName, string>> };

const EMAIL = /^[^@\s]+@[^@\s.]+(\.[^@\s.]+)+$/;

export function parseDetails(form: FormData): DetailsResult {
  const firstName = trimmed(form.get("firstName"));
  const lastName = trimmed(form.get("lastName"));
  const email = trimmed(form.get("email"));
  const phoneRaw = trimmed(form.get("phone"));
  // Line endings count once, as the textarea's counter shows them.
  const note = text(form.get("note")).replace(/\r\n/g, "\n").trim();
  const errors: Partial<Record<FieldName, string>> = {};

  if (!firstName) errors.firstName = "Enter your first name.";
  else if (firstName.length > NAME_MAX)
    errors.firstName = `Keep your first name to ${NAME_MAX} characters or fewer.`;
  if (!lastName) errors.lastName = "Enter your last name.";
  else if (lastName.length > NAME_MAX)
    errors.lastName = `Keep your last name to ${NAME_MAX} characters or fewer.`;
  if (!email) errors.email = "Enter your email address.";
  else if (email.length > 254 || !EMAIL.test(email)) {
    errors.email = "Enter an email address like name@example.com.";
  }
  const phone = phoneRaw ? parseUsPhone(phoneRaw) : null;
  if (phoneRaw && !phone) {
    errors.phone =
      "Enter a US phone number with 10 digits, like (512) 555-0142, or leave it empty.";
  }
  if ([...note].length > NOTE_MAX)
    errors.note = `Keep the note to ${NOTE_MAX} characters or fewer.`;

  if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };
  return {
    ok: true,
    details: { firstName, lastName, email: email.toLowerCase(), phone, note: note || null },
  };
}

/** The slot fields from the form; null when any is missing or malformed. */
export function parseSlotChoice(form: FormData): SlotChoice | null {
  const r = slotChoice.safeParse({
    serviceId: text(form.get("serviceId")),
    staffId: text(form.get("staffId")),
    start: text(form.get("start")),
    tz: text(form.get("tz")) || undefined,
  });
  return r.success ? r.data : null;
}
