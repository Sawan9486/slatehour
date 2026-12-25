"use server";

// The calendar's actions (ARCHITECTURE: createDashboardBooking, setBookingStatus). Each starts
// with requireRole for the business in the path, then one withTenant transaction; emails are
// written in it and delivered after the commit, and a deposit refund is asked for after it too.
// Staff act only on their own column: anyone else's booking or column reads as not found.

import { z } from "zod";
import { env } from "@/env";
import { cancelByBusiness } from "@/lib/booking/cancel";
import { markOutcome } from "@/lib/booking/outcome";
import { withTenant } from "@/lib/db";
import { accessFailure, actionAccess } from "@/lib/dashboard/access";
import { bookFromDashboard, forStaff } from "@/lib/dashboard/book";
import { writeBookedEmails, writeCanceledEmail } from "@/lib/email/booking-emails";
import { deliverCopies, deliveryConfig, recordDelivery, type WrittenEmail } from "@/lib/email/send";
import { parseDetails, type FieldName } from "@/lib/public/booking-form";
import { clockOf, dayOf, shortDateOf, wallOf } from "@/lib/public/slot-format";
import { localToUtc } from "@/lib/dates";
import { appDepositDeps } from "@/lib/payments/app-deps";
import { refundDeposit } from "@/lib/payments/deposits";
import { tenantFacts } from "@/lib/dashboard/queries";
import { DESK_BOOKING_LIMIT } from "@/lib/rate-limit";
import { withinLimit } from "@/lib/request-limit";

type Failure = {
  ok: false;
  code: string;
  message: string;
  fieldErrors?: Partial<Record<FieldName | "service" | "start", string>>;
};

/** A nearby open time: the local date and "HH:mm" in the business's zone, and a label. */
export type Suggestion = { date: string; time: string; staffId: string; label: string };

export type CreateState =
  { ok: true; bookingId: string; message: string } | (Failure & { alternatives?: Suggestion[] });

export type StatusState = { ok: true; message: string } | Failure;

const UUID = z.string().uuid();
// The local date and wall-clock time in the business's zone; the server makes the instant.
const SLOT = z.object({
  serviceId: UUID,
  staffId: UUID,
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
});

async function deliver(tenantId: string, written: WrittenEmail[]) {
  const config = deliveryConfig(env);
  if (config.mode === "outbox" || written.length === 0) return;
  await withTenant(tenantId, (tx) => deliverCopies(written, config, null, recordDelivery(tx)));
}

function unexpected(error: unknown): Failure {
  const denied = accessFailure(error);
  if (denied) return denied;
  console.error("Dashboard action failed:", error instanceof Error ? error.name : "unknown");
  return { ok: false, code: "ERROR", message: "Something went wrong. Try again." };
}

/** New booking from the calendar: the clicked staff column and time, a service, the client. */
export async function createDashboardBooking(slug: string, form: FormData): Promise<CreateState> {
  try {
    const access = await actionAccess(slug, "staff");
    const slot = SLOT.safeParse({
      serviceId: form.get("serviceId"),
      staffId: form.get("staffId"),
      date: form.get("date"),
      time: form.get("time"),
    });
    const parsed = forStaff(parseDetails(form));
    if (!slot.success || !parsed.ok) {
      return {
        ok: false,
        code: "VALIDATION",
        message: "Check the highlighted fields.",
        fieldErrors: {
          ...(parsed.ok ? {} : parsed.fieldErrors),
          ...(slot.success ? {} : { service: "Choose a service.", start: "Choose a time." }),
        },
      };
    }
    if (access.role !== "owner" && slot.data.staffId !== access.staffId) {
      return {
        ok: false,
        code: "NOT_FOUND",
        message: "You can add bookings to your own column only.",
      };
    }
    const pepper = env.TOKEN_PEPPER;
    if (!pepper) {
      console.error("TOKEN_PEPPER is not set; dashboard booking is off.");
      return { ok: false, code: "ERROR", message: "Booking isn't available right now." };
    }
    if (!(await withinLimit(DESK_BOOKING_LIMIT, access.tenantId))) {
      return {
        ok: false,
        code: "LIMITED",
        message: "That's a lot of bookings in an hour, even for a busy desk. Try again later.",
      };
    }
    const now = new Date();
    const config = deliveryConfig(env);
    const out = await withTenant(access.tenantId, async (tx) => {
      const tenant = await tenantFacts(tx, access.tenantId);
      const start = localToUtc(slot.data.date, slot.data.time, tenant.timezone);
      if (!start) return { r: null, written: [] as WrittenEmail[], zone: tenant.timezone };
      const r = await bookFromDashboard(tx, {
        tenantId: access.tenantId,
        serviceId: slot.data.serviceId,
        staffId: slot.data.staffId,
        start,
        details: parsed.details,
        now,
        pepper,
        actor: access.role,
      });
      if (!r.ok) return { r, written: [] as WrittenEmail[], zone: tenant.timezone };
      // The client's confirmation; no "new booking" notice, since the business made it.
      const written = await writeBookedEmails(
        tx,
        access.tenantId,
        r.bookingId,
        { appUrl: env.NEXT_PUBLIC_APP_URL, config, now },
        { notice: false },
      );
      return { r, written, zone: tenant.timezone };
    });
    await deliver(access.tenantId, out.written);
    const { r, zone } = out;
    if (!r) {
      return {
        ok: false,
        code: "VALIDATION",
        message: "Check the highlighted fields.",
        fieldErrors: { start: "That time doesn't exist on this day (the clocks change)." },
      };
    }
    if (r.ok) {
      return {
        ok: true,
        bookingId: r.bookingId,
        message: `Booked. ${parsed.details.firstName}'s confirmation is in the outbox.`,
      };
    }
    if (r.code === "SLOT_TAKEN") {
      return {
        ok: false,
        code: "SLOT_TAKEN",
        message:
          "That time isn't open: it overlaps a booking, a break or time off, falls outside hours, or is inside the booking notice.",
        alternatives: r.alternatives.map((a) => ({
          date: dayOf(a.start, zone),
          time: wallOf(a.start, zone),
          staffId: a.staffId,
          label: `${shortDateOf(a.start, zone)}, ${clockOf(a.start, zone)} with ${a.staffName}`,
        })),
      };
    }
    return {
      ok: false,
      code: r.code,
      message:
        r.code === "STAFF_DOESNT_DO_SERVICE"
          ? "That person doesn't do this service."
          : r.code === "STAFF_INACTIVE"
            ? "That person isn't taking bookings."
            : "That service isn't available any more.",
    };
  } catch (error) {
    return unexpected(error);
  }
}

const STATUS = z.object({
  bookingId: UUID,
  action: z.enum(["completed", "no_show", "cancel"]),
  refundLate: z.boolean().optional(),
});

/** Completed, no-show or cancel, from the side panel. */
export async function setBookingStatus(
  slug: string,
  input: z.input<typeof STATUS>,
): Promise<StatusState> {
  try {
    const access = await actionAccess(slug, "staff");
    const parsed = STATUS.safeParse(input);
    if (!parsed.success) return { ok: false, code: "VALIDATION", message: "That didn't work." };
    const { bookingId, action } = parsed.data;
    const own = access.role === "owner" ? undefined : (access.staffId ?? "");
    const now = new Date();

    if (action !== "cancel") {
      const r = await withTenant(access.tenantId, (tx) =>
        markOutcome(tx, { bookingId, outcome: action, actor: access.role, now, onlyStaffId: own }),
      );
      if (r.ok) {
        return {
          ok: true,
          message:
            action === "completed"
              ? "Marked completed."
              : r.depositStatus === "forfeited"
                ? "Marked as a no-show. The deposit is kept."
                : "Marked as a no-show.",
        };
      }
      return {
        ok: false,
        code: r.code,
        message:
          r.code === "NOT_STARTED"
            ? "This appointment hasn't started yet."
            : r.code === "NOT_ACTIVE"
              ? "This booking was already changed. The calendar is updated."
              : "That booking isn't here any more.",
      };
    }

    const config = deliveryConfig(env);
    const out = await withTenant(access.tenantId, async (tx) => {
      const r = await cancelByBusiness(tx, {
        bookingId,
        actor: access.role,
        now,
        // Refunding a deposit outside the policy is the owner's choice only.
        refundLate: access.role === "owner" && parsed.data.refundLate === true,
        onlyStaffId: own,
      });
      if (!r.ok) return { r, written: [] as WrittenEmail[] };
      const email = await writeCanceledEmail(tx, access.tenantId, r.bookingId, {
        appUrl: env.NEXT_PUBLIC_APP_URL,
        config,
        now,
      });
      return { r, written: [email] };
    });
    await deliver(access.tenantId, out.written);
    const r = out.r;
    if (!r.ok) {
      return {
        ok: false,
        code: r.code,
        message:
          r.code === "NOT_ACTIVE"
            ? "This booking was already changed. The calendar is updated."
            : "That booking isn't here any more.",
      };
    }
    // F23: the refund after the commit; on failure it stays refund_due for the hourly job.
    const deps = r.refundDue ? appDepositDeps() : null;
    if (deps) await refundDeposit(deps, access.tenantId, r.bookingId, new Date());
    return {
      ok: true,
      message:
        r.depositStatus === "refund_due"
          ? deps
            ? "Canceled. The deposit is being refunded, and the client's email is in the outbox."
            : "Canceled. The deposit refund is due; the client's email is in the outbox."
          : r.depositStatus === "forfeited"
            ? "Canceled. The deposit is kept under the policy; the client's email is in the outbox."
            : "Canceled. The client's email is in the outbox.",
    };
  } catch (error) {
    return unexpected(error);
  }
}
