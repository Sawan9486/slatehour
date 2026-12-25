// The six emails (PRD F10.1) as content: subject, preview line and a short list of blocks. One
// model per email renders to HTML (render.ts, React Email) and to plain text, so the two can't
// say different things. Copy follows each business's voice (DEMO_DATA.md); no emoji anywhere.

import type { EmailKind } from "@/lib/db/values";
import { formatCents } from "@/lib/money";
import { formatUsPhone } from "@/lib/phone";
import { clockOf, longDateOf, shortDateOf } from "@/lib/public/slot-format";
import { zoneName } from "@/lib/public/zone";
import { depositNote } from "@/lib/booking/deposit";

export type EmailBrand = {
  slug: string;
  name: string;
  accentHex: string;
  phone: string | null;
  email: string;
  addressLine: string;
  /** "Central Time (Austin)". */
  zoneLabel: string;
  timezone: string;
  policyLine: string;
  arrivalLine: string | null;
};

export type Appointment = {
  serviceName: string;
  staffName: string;
  start: Date;
  end: Date;
  /** The client's own zone, when they chose to see times in it (F20). */
  clientZone: string | null;
  priceCents: number;
  depositCents: number;
  depositStatus: string;
};

export type Row = { label: string; value: string; detail?: string };

export type Block =
  | { type: "text"; text: string }
  | { type: "muted"; text: string }
  | {
      type: "card";
      label: string;
      title: string;
      rows: Row[];
      /** Shown struck through above the title: the old time on a Changed email. */
      was?: string;
      canceled?: boolean;
    }
  | { type: "button"; text: string; href: string }
  | { type: "link"; before: string; text: string; href: string }
  | { type: "rule" };

export type EmailContent = {
  kind: EmailKind;
  subject: string;
  preview: string;
  fromName: string;
  blocks: Block[];
  /** One line under the sign-off: where the business is and how to reach it. */
  footer: string;
};

type Voice = {
  confirmed: (weekday: string) => string;
  changed: string;
  canceled: string;
  canceledBack: string;
  reminder: string;
  manageLinks: string;
  hello: (first: string) => string;
};

const VOICES: Record<string, Voice> = {
  "juniper-row": {
    hello: (first) => `Hi ${first},`,
    confirmed: (weekday) => `You're booked in. See you ${weekday}.`,
    changed: "Your appointment has moved. Here's the new time.",
    canceled: "Your appointment is canceled, and the time is free again.",
    canceledBack: "Come back whenever you like.",
    reminder: "A quick reminder about your appointment with us.",
    manageLinks: "Here are your upcoming appointments with us. Each link opens that booking.",
  },
  stonecrop: {
    hello: (first) => `Hello ${first},`,
    confirmed: () => "Your appointment is booked. The details are below.",
    changed: "We've moved your appointment to the time below.",
    canceled: "Your appointment has been canceled.",
    canceledBack: "If you'd like to book another time, you can do it online.",
    reminder: "This is a reminder of your upcoming appointment.",
    manageLinks: "These are your upcoming appointments. Each link opens that booking.",
  },
};

const GENERIC: Voice = {
  hello: (first) => `Hello ${first},`,
  confirmed: () => "Your appointment is booked. The details are below.",
  changed: "Your appointment has moved to the time below.",
  canceled: "Your appointment has been canceled.",
  canceledBack: "You can book another time online.",
  reminder: "This is a reminder of your upcoming appointment.",
  manageLinks: "These are your upcoming appointments. Each link opens that booking.",
};

const voiceOf = (slug: string) => VOICES[slug] ?? GENERIC;

function when(brand: EmailBrand, at: Date): string {
  return `${shortDateOf(at, brand.timezone)}, ${clockOf(at, brand.timezone)}`;
}

function footerOf(brand: EmailBrand): string {
  return [brand.name, brand.addressLine, brand.phone ? formatUsPhone(brand.phone) : null]
    .filter(Boolean)
    .join(" · ");
}

function appointmentCard(
  brand: EmailBrand,
  a: Appointment,
  extra: { was?: string; canceled?: boolean } = {},
): Block {
  const zone = brand.timezone;
  const local = a.clientZone && a.clientZone !== zone ? a.clientZone : null;
  return {
    type: "card",
    label: "Appointment",
    title: longDateOf(a.start, zone),
    rows: [
      {
        label: "Time",
        value: `${clockOf(a.start, zone)} – ${clockOf(a.end, zone)} ${brand.zoneLabel}`,
        detail: local
          ? `${clockOf(a.start, local)} – ${clockOf(a.end, local)} ${zoneName(local, a.start)}`
          : undefined,
      },
      { label: "Service", value: a.serviceName },
      { label: "With", value: a.staffName },
      { label: "Where", value: brand.addressLine },
    ],
    ...extra,
  };
}

/** The deposit sentence from lib/booking/deposit.ts: never says "paid" unless it is. */
function depositBlock(a: Appointment, status: string): Block | null {
  const text = depositNote(a.depositCents, a.depositStatus, status);
  if (!text) return null;
  return { type: a.depositStatus === "paid" ? "text" : "muted", text };
}

const present = (blocks: (Block | null | false)[]): Block[] =>
  blocks.filter((b): b is Block => Boolean(b));

export type ClientLinks = { manage: string; bookAgain: string };

export function confirmedEmail(
  brand: EmailBrand,
  client: { firstName: string },
  a: Appointment,
  links: ClientLinks,
): EmailContent {
  const voice = voiceOf(brand.slug);
  const weekday = longDateOf(a.start, brand.timezone).split(",")[0]!;
  return {
    kind: "confirmed",
    subject: `Your appointment at ${brand.name}, ${when(brand, a.start)}`,
    preview: `${a.serviceName} with ${a.staffName}, ${when(brand, a.start)}.`,
    fromName: `${brand.name} via Slatehour`,
    blocks: present([
      { type: "text", text: voice.hello(client.firstName) },
      { type: "text", text: voice.confirmed(weekday) },
      appointmentCard(brand, a),
      brand.arrivalLine ? { type: "text", text: brand.arrivalLine } : null,
      depositBlock(a, "confirmed"),
      { type: "button", text: "Manage booking", href: links.manage },
      { type: "muted", text: "The appointment.ics attachment adds it to your calendar." },
      { type: "rule" },
      { type: "muted", text: brand.policyLine },
    ]),
    footer: footerOf(brand),
  };
}

export function changedEmail(
  brand: EmailBrand,
  client: { firstName: string },
  a: Appointment,
  previousStart: Date,
  links: ClientLinks,
): EmailContent {
  const voice = voiceOf(brand.slug);
  return {
    kind: "changed",
    subject: `Changed: your appointment at ${brand.name} is now ${when(brand, a.start)}`,
    preview: `Now ${when(brand, a.start)}. Was ${when(brand, previousStart)}.`,
    fromName: `${brand.name} via Slatehour`,
    blocks: present([
      { type: "text", text: voice.hello(client.firstName) },
      { type: "text", text: voice.changed },
      appointmentCard(brand, a, {
        was: `${longDateOf(previousStart, brand.timezone)}, ${clockOf(previousStart, brand.timezone)}`,
      }),
      depositBlock(a, "confirmed"),
      { type: "button", text: "Manage booking", href: links.manage },
      {
        type: "muted",
        text: "The attached appointment.ics updates the event already in your calendar.",
      },
      { type: "rule" },
      { type: "muted", text: brand.policyLine },
    ]),
    footer: footerOf(brand),
  };
}

export function canceledEmail(
  brand: EmailBrand,
  client: { firstName: string },
  a: Appointment,
  links: ClientLinks,
): EmailContent {
  const voice = voiceOf(brand.slug);
  return {
    kind: "canceled",
    subject: `Canceled: your appointment at ${brand.name}, ${when(brand, a.start)}`,
    preview: `${a.serviceName}, ${when(brand, a.start)}: canceled.`,
    fromName: `${brand.name} via Slatehour`,
    blocks: present([
      { type: "text", text: voice.hello(client.firstName) },
      { type: "text", text: voice.canceled },
      appointmentCard(brand, a, { canceled: true }),
      depositBlock(a, "canceled"),
      { type: "text", text: voice.canceledBack },
      { type: "button", text: "Book another time", href: links.bookAgain },
      {
        type: "muted",
        text: "The attached appointment.ics removes the event from your calendar.",
      },
    ]),
    footer: footerOf(brand),
  };
}

export function reminderEmail(
  brand: EmailBrand,
  client: { firstName: string },
  a: Appointment,
  links: ClientLinks,
): EmailContent {
  const voice = voiceOf(brand.slug);
  return {
    kind: "reminder",
    subject: `Reminder: your appointment at ${brand.name}, ${when(brand, a.start)}`,
    preview: `${a.serviceName} with ${a.staffName}, ${when(brand, a.start)}.`,
    fromName: `${brand.name} via Slatehour`,
    blocks: present([
      { type: "text", text: voice.hello(client.firstName) },
      { type: "text", text: voice.reminder },
      appointmentCard(brand, a),
      brand.arrivalLine ? { type: "text", text: brand.arrivalLine } : null,
      { type: "link", before: "Need to change it?", text: "Manage booking", href: links.manage },
      { type: "rule" },
      { type: "muted", text: brand.policyLine },
    ]),
    footer: footerOf(brand),
  };
}

/** Find my booking (F21). Holds manage links: shown in the dashboard outbox only, never public. */
export function manageLinksEmail(
  brand: EmailBrand,
  client: { firstName: string },
  bookings: { appointment: Appointment; manage: string }[],
  links: { bookAgain: string },
): EmailContent {
  const voice = voiceOf(brand.slug);
  const list: Block[] =
    bookings.length === 0
      ? [
          { type: "text", text: "We couldn't find any upcoming appointments for this address." },
          { type: "button", text: "Book an appointment", href: links.bookAgain },
        ]
      : bookings.flatMap(({ appointment, manage }) => [
          appointmentCard(brand, appointment),
          { type: "link", before: "", text: "Manage this booking", href: manage } as Block,
        ]);
  return {
    kind: "manage_links",
    subject: `Your bookings at ${brand.name}`,
    preview: "Links to your upcoming appointments.",
    fromName: `${brand.name} via Slatehour`,
    blocks: [
      { type: "text", text: voice.hello(client.firstName) },
      {
        type: "text",
        text: bookings.length > 0 ? voice.manageLinks : "You asked for your booking links.",
      },
      ...list,
      { type: "rule" },
      {
        type: "muted",
        text: "If you didn't ask for this email, you can ignore it. Nothing has changed.",
      },
    ],
    footer: footerOf(brand),
  };
}

/** To the business: a new booking came in. No manage link: the dashboard is the way in. */
export function newBookingEmail(
  brand: EmailBrand,
  client: { name: string; email: string; phone: string | null; note: string | null },
  a: Appointment,
  links: { dashboard: string },
): EmailContent {
  return {
    kind: "new_booking",
    subject: `New booking: ${client.name}, ${a.serviceName}, ${when(brand, a.start)}`,
    preview: `${client.name} booked ${a.serviceName} with ${a.staffName}.`,
    fromName: "Slatehour",
    blocks: present([
      { type: "text", text: `${client.name} booked online.` },
      {
        type: "card",
        label: "New booking",
        title: longDateOf(a.start, brand.timezone),
        rows: [
          {
            label: "Time",
            value: `${clockOf(a.start, brand.timezone)} – ${clockOf(a.end, brand.timezone)} ${brand.zoneLabel}`,
          },
          { label: "Service", value: `${a.serviceName}, ${formatCents(a.priceCents)}` },
          { label: "With", value: a.staffName },
          { label: "Client", value: client.name },
          { label: "Email", value: client.email },
          ...(client.phone ? [{ label: "Phone", value: formatUsPhone(client.phone) }] : []),
          ...(client.note ? [{ label: "Note", value: client.note }] : []),
        ],
      },
      a.depositCents > 0
        ? {
            type: "muted",
            text:
              a.depositStatus === "paid"
                ? `Deposit ${formatCents(a.depositCents)}: paid online.`
                : `Deposit ${formatCents(a.depositCents)}: not taken. Online deposits aren't switched on in this demo yet.`,
          }
        : null,
      { type: "button", text: "Open the dashboard", href: links.dashboard },
    ]),
    footer: `Sent by Slatehour to ${brand.name}.`,
  };
}
