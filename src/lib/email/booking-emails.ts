// The emails a booking change causes, written inside the same withTenant transaction as the
// change. Manage tokens are stored only as hashes, and email_log keeps every email, so the
// stored copies (HTML, plain text and appointment.ics) carry a fixed stand-in path instead of
// the client's manage link: OUTBOX_COPY_TOKEN. No client receives these emails on this demo;
// the client's own link is on their confirmation page. Only currentIcs, which is built per
// request and never stored, carries the real link.

import { eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { bookings, clients, services, staff, tenants } from "@/lib/db/schema";
import { appointmentIcs } from "@/lib/ics/appointment";
import { addressLine } from "@/lib/public/address";
import { zoneLabel } from "@/lib/public/zone";
import { tenantCopy } from "@/lib/tenancy/copy";
import {
  canceledEmail,
  changedEmail,
  confirmedEmail,
  manageLinksEmail,
  newBookingEmail,
  reminderEmail,
  type Appointment,
  type EmailBrand,
} from "./content";
import { sendEmail, type DeliveryConfig, type WrittenEmail } from "./send";

export type EmailContext = {
  appUrl: string;
  config: DeliveryConfig;
  now: Date;
  /** The ICS SEQUENCE when it isn't the booking's current one (the seed's history only). */
  sequence?: number;
};

type Facts = {
  brand: EmailBrand;
  tenantEmail: string | null;
  appointment: Appointment;
  bookingId: string;
  icsSequence: number;
  client: { firstName: string; lastName: string; email: string; phone: string | null };
  note: string | null;
};

async function factsFor(tx: Tx, tenantId: string, bookingId: string): Promise<Facts> {
  const [row] = await tx
    .select({
      tenantSlug: tenants.slug,
      tenantName: tenants.name,
      accentHex: tenants.accentHex,
      phone: tenants.phone,
      tenantEmail: tenants.email,
      address: tenants.address,
      timezone: tenants.timezone,
      window: tenants.cancellationWindowHours,
      serviceName: services.name,
      staffName: staff.displayName,
      start: bookings.startAt,
      end: bookings.endAt,
      clientZone: bookings.clientTimezone,
      priceCents: bookings.priceCents,
      depositCents: bookings.depositCents,
      depositStatus: bookings.depositStatus,
      icsSequence: bookings.icsSequence,
      note: bookings.clientNote,
      firstName: clients.firstName,
      lastName: clients.lastName,
      email: clients.email,
      clientPhone: clients.phone,
    })
    .from(bookings)
    .innerJoin(tenants, eq(tenants.id, bookings.tenantId))
    .innerJoin(services, eq(services.id, bookings.serviceId))
    .innerJoin(staff, eq(staff.id, bookings.staffId))
    .innerJoin(clients, eq(clients.id, bookings.clientId))
    .where(eq(bookings.id, bookingId));
  if (!row) throw new Error("Booking not found for its emails.");
  const copy = tenantCopy(row.tenantSlug, row.window);
  return {
    brand: {
      slug: row.tenantSlug,
      name: row.tenantName,
      accentHex: row.accentHex,
      phone: row.phone,
      email: row.tenantEmail ?? "",
      addressLine: addressLine(row.address),
      zoneLabel: zoneLabel(row.timezone, row.address.city),
      timezone: row.timezone,
      policyLine: copy.policyLine,
      arrivalLine: copy.arrivalLine,
    },
    tenantEmail: row.tenantEmail,
    appointment: {
      serviceName: row.serviceName,
      staffName: row.staffName,
      start: row.start,
      end: row.end,
      clientZone: row.clientZone,
      priceCents: row.priceCents,
      depositCents: row.depositCents,
      depositStatus: row.depositStatus,
    },
    bookingId,
    icsSequence: row.icsSequence,
    client: {
      firstName: row.firstName,
      lastName: row.lastName,
      email: row.email,
      phone: row.clientPhone,
    },
    note: row.note,
  };
}

/** The manage path segment in stored email copies: never a real token (see the top). */
export const OUTBOX_COPY_TOKEN = "outbox-copy";

function links(appUrl: string, slug: string, token: string = OUTBOX_COPY_TOKEN) {
  const base = new URL(appUrl);
  return {
    manage: new URL(`/b/${slug}/m/${token}`, base).toString(),
    bookAgain: new URL(`/b/${slug}`, base).toString(),
    dashboard: new URL("/dashboard", base).toString(),
  };
}

function ics(
  f: Facts,
  method: "REQUEST" | "CANCEL",
  l: { manage: string; bookAgain: string },
  now: Date,
  sequence = f.icsSequence,
): string {
  const a = f.appointment;
  return appointmentIcs({
    bookingId: f.bookingId,
    sequence,
    method,
    start: a.start,
    end: a.end,
    summary: `${a.serviceName} at ${f.brand.name}`,
    description:
      method === "CANCEL"
        ? `Canceled. Book another time: ${l.bookAgain}`
        : `With ${a.staffName}.\nManage or cancel: ${l.manage}`,
    location: f.brand.addressLine,
    organizer: { name: f.brand.name, email: f.brand.email || "no-reply@example.com" },
    attendee: { name: `${f.client.firstName} ${f.client.lastName}`, email: f.client.email },
    stamp: now,
  });
}

const clientName = (f: Facts) => `${f.client.firstName} ${f.client.lastName}`;

/** Booked: "confirmed" to the client (with appointment.ics) and "new booking" to the business. */
export async function writeBookedEmails(
  tx: Tx,
  tenantId: string,
  bookingId: string,
  ctx: EmailContext,
  options: { notice?: boolean } = {},
): Promise<WrittenEmail[]> {
  const f = await factsFor(tx, tenantId, bookingId);
  const l = links(ctx.appUrl, f.brand.slug);
  const written = [
    await sendEmail(
      tx,
      {
        tenantId,
        bookingId,
        toEmail: f.client.email,
        toName: clientName(f),
        content: confirmedEmail(f.brand, f.client, f.appointment, l),
        brand: f.brand,
        ics: ics(f, "REQUEST", l, ctx.now, ctx.sequence),
      },
      ctx.config,
      ctx.now,
    ),
  ];
  if (f.tenantEmail && options.notice !== false) {
    written.push(
      await sendEmail(
        tx,
        {
          tenantId,
          bookingId,
          toEmail: f.tenantEmail,
          toName: f.brand.name,
          content: newBookingEmail(
            f.brand,
            { name: clientName(f), email: f.client.email, phone: f.client.phone, note: f.note },
            f.appointment,
            l,
          ),
          brand: f.brand,
          ics: null,
        },
        ctx.config,
        ctx.now,
      ),
    );
  }
  return written;
}

/** Rescheduled: "changed" with the updated appointment.ics (SEQUENCE already raised). */
export async function writeChangedEmail(
  tx: Tx,
  tenantId: string,
  bookingId: string,
  previousStart: Date,
  ctx: EmailContext,
): Promise<WrittenEmail> {
  const f = await factsFor(tx, tenantId, bookingId);
  const l = links(ctx.appUrl, f.brand.slug);
  return sendEmail(
    tx,
    {
      tenantId,
      bookingId,
      toEmail: f.client.email,
      toName: clientName(f),
      content: changedEmail(f.brand, f.client, f.appointment, previousStart, l),
      brand: f.brand,
      ics: ics(f, "REQUEST", l, ctx.now, ctx.sequence),
    },
    ctx.config,
    ctx.now,
  );
}

/** Canceled: "canceled" with METHOD:CANCEL. */
export async function writeCanceledEmail(
  tx: Tx,
  tenantId: string,
  bookingId: string,
  ctx: EmailContext,
): Promise<WrittenEmail> {
  const f = await factsFor(tx, tenantId, bookingId);
  const l = links(ctx.appUrl, f.brand.slug);
  return sendEmail(
    tx,
    {
      tenantId,
      bookingId,
      toEmail: f.client.email,
      toName: clientName(f),
      content: canceledEmail(f.brand, f.client, f.appointment, l),
      brand: f.brand,
      ics: ics(f, "CANCEL", l, ctx.now, ctx.sequence),
    },
    ctx.config,
    ctx.now,
  );
}

/** The day-before reminder (sent by the reminders job; the seed writes some). */
export async function writeReminderEmail(
  tx: Tx,
  tenantId: string,
  bookingId: string,
  ctx: EmailContext,
): Promise<WrittenEmail> {
  const f = await factsFor(tx, tenantId, bookingId);
  const l = links(ctx.appUrl, f.brand.slug);
  return sendEmail(
    tx,
    {
      tenantId,
      bookingId,
      toEmail: f.client.email,
      toName: clientName(f),
      content: reminderEmail(f.brand, f.client, f.appointment, l),
      brand: f.brand,
      ics: null,
    },
    ctx.config,
    ctx.now,
  );
}

/**
 * Find my booking (F21): one email listing these bookings, all of one client. Like every stored
 * email its links are stand-ins (see the top), and it is never shown on a public page: it isn't
 * about one booking, so the client's own emails page leaves it out.
 */
export async function writeManageLinksEmail(
  tx: Tx,
  tenantId: string,
  bookingIds: string[],
  ctx: EmailContext,
): Promise<WrittenEmail> {
  const all: Facts[] = [];
  for (const id of bookingIds) all.push(await factsFor(tx, tenantId, id));
  const f = all[0]!;
  const l = links(ctx.appUrl, f.brand.slug);
  return sendEmail(
    tx,
    {
      tenantId,
      bookingId: null,
      toEmail: f.client.email,
      toName: clientName(f),
      content: manageLinksEmail(
        f.brand,
        f.client,
        all.map((x) => ({ appointment: x.appointment, manage: l.manage })),
        l,
      ),
      brand: f.brand,
      ics: null,
    },
    ctx.config,
    ctx.now,
  );
}

/** The booking's calendar file as it stands now (manage page "Add to calendar"). */
export async function currentIcs(
  tx: Tx,
  tenantId: string,
  bookingId: string,
  token: string,
  appUrl: string,
  now: Date,
): Promise<string> {
  const f = await factsFor(tx, tenantId, bookingId);
  const l = links(appUrl, f.brand.slug, token);
  const canceled = await isCanceled(tx, bookingId);
  return ics(f, canceled ? "CANCEL" : "REQUEST", l, now);
}

async function isCanceled(tx: Tx, bookingId: string): Promise<boolean> {
  const [row] = await tx
    .select({ status: bookings.status })
    .from(bookings)
    .where(eq(bookings.id, bookingId));
  return row?.status === "canceled";
}
