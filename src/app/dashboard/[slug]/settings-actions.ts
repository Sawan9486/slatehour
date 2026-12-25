"use server";

// Services, staff, hours, breaks and time off (PRD F3, F4, F22, F24). Every action checks the
// role first. Owners change everything; staff change only their own breaks and time off (F4.5),
// and anything else of someone else's answers NOT_FOUND, like a foreign ID.

import { eq } from "drizzle-orm";
import { z } from "zod";
import { withTenant, type Tx } from "@/lib/db";
import { staff, tenants } from "@/lib/db/schema";
import { accessFailure, actionAccess } from "@/lib/dashboard/access";
import { saveService, saveStaff } from "@/lib/dashboard/catalog";
import {
  parseService,
  parseStaff,
  parseTimeOff,
  parseWeekly,
  type Fields,
} from "@/lib/dashboard/forms";
import { limitsFor, planForStaff, PLAN_LIMITS } from "@/lib/dashboard/plans";
import {
  addTimeOff,
  deleteTimeOff,
  mayEditSchedule,
  replaceWeekly,
  type Conflict,
} from "@/lib/dashboard/schedule";

type Failure = { ok: false; code: string; message: string; fieldErrors?: Record<string, string> };
export type SaveState = { ok: true; message: string; id?: string } | Failure;
export type TimeOffState = { ok: true; message: string } | (Failure & { conflicts?: Conflict[] });

const UUID = z.uuid();
const NOT_FOUND: Failure = {
  ok: false,
  code: "NOT_FOUND",
  message: "That isn't there any more. Reload the page.",
};
const CHECK: Failure = { ok: false, code: "VALIDATION", message: "Check the highlighted fields." };

function fieldsOf(form: FormData): Fields {
  const f: Fields = {};
  for (const [k, v] of form.entries()) if (typeof v === "string") f[k] = v;
  return f;
}

function unexpected(error: unknown): Failure {
  const denied = accessFailure(error);
  if (denied) return denied;
  console.error("Settings action failed:", error instanceof Error ? error.name : "unknown");
  return { ok: false, code: "ERROR", message: "Something went wrong. Try again." };
}

const idOrNull = (id: string | null) =>
  id === null ? null : UUID.safeParse(id).success ? id : undefined;

async function staffExists(tx: Tx, id: string): Promise<boolean> {
  const [row] = await tx.select({ id: staff.id }).from(staff).where(eq(staff.id, id));
  return Boolean(row);
}

export async function saveServiceAction(
  slug: string,
  id: string | null,
  form: FormData,
): Promise<SaveState> {
  try {
    const access = await actionAccess(slug, "owner");
    const serviceId = idOrNull(id);
    if (serviceId === undefined) return NOT_FOUND;
    return await withTenant(access.tenantId, async (tx) => {
      const [tenant] = await tx
        .select({ plan: tenants.plan })
        .from(tenants)
        .where(eq(tenants.id, access.tenantId));
      const depositsAllowed = limitsFor(tenant!.plan).deposits;
      const parsed = parseService(fieldsOf(form), { depositsAllowed });
      if (!parsed.ok) return { ...CHECK, fieldErrors: parsed.fieldErrors };
      const saved = await saveService(tx, {
        tenantId: access.tenantId,
        id: serviceId,
        value: parsed.value,
        depositsAllowed,
      });
      if (!saved) return NOT_FOUND;
      return {
        ok: true as const,
        id: saved,
        message: serviceId ? `Saved ${parsed.value.name}.` : `Added ${parsed.value.name}.`,
      };
    });
  } catch (error) {
    return unexpected(error);
  }
}

export async function saveStaffAction(
  slug: string,
  id: string | null,
  form: FormData,
): Promise<SaveState> {
  try {
    const access = await actionAccess(slug, "owner");
    const staffId = idOrNull(id);
    if (staffId === undefined) return NOT_FOUND;
    const ids = form.getAll("serviceIds").filter((v): v is string => typeof v === "string");
    const parsed = parseStaff(fieldsOf(form), ids);
    if (!parsed.ok) return { ...CHECK, fieldErrors: parsed.fieldErrors };
    return await withTenant(access.tenantId, async (tx) => {
      const r = await saveStaff(tx, {
        tenantId: access.tenantId,
        id: staffId,
        value: parsed.value,
      });
      if (r.ok) {
        return {
          ok: true as const,
          id: r.id,
          message: staffId
            ? `Saved ${parsed.value.displayName}.`
            : `Added ${parsed.value.displayName}.`,
        };
      }
      if (r.code === "PLAN_LIMIT") {
        const next = planForStaff(r.limit + 1);
        return {
          ok: false as const,
          code: "PLAN_LIMIT",
          message: next
            ? `Your plan has room for ${r.limit} active staff. ${PLAN_LIMITS[next].label} takes up to ${PLAN_LIMITS[next].staff}; you can change plan on the Billing page, or turn someone off first.`
            : `Your plan has room for ${r.limit} active staff. Turn someone off first.`,
        };
      }
      return NOT_FOUND;
    });
  } catch (error) {
    return unexpected(error);
  }
}

/** Saves a whole week of working hours (owner) or breaks (owner, or staff for themselves). */
export async function saveWeekAction(
  slug: string,
  staffId: string,
  kind: "hours" | "breaks",
  form: FormData,
): Promise<SaveState> {
  try {
    const access = await actionAccess(slug, kind === "hours" ? "owner" : "staff");
    if (!UUID.safeParse(staffId).success || !mayEditSchedule(access, staffId, kind))
      return NOT_FOUND;
    const parsed = parseWeekly(fieldsOf(form), kind);
    if (!parsed.ok) return { ...CHECK, fieldErrors: parsed.fieldErrors };
    return await withTenant(access.tenantId, async (tx) => {
      if (!(await staffExists(tx, staffId))) return NOT_FOUND;
      await replaceWeekly(tx, { tenantId: access.tenantId, staffId, kind, ranges: parsed.value });
      return { ok: true as const, message: kind === "hours" ? "Hours saved." : "Breaks saved." };
    });
  } catch (error) {
    return unexpected(error);
  }
}

/** Adds time off. Bookings it overlaps are listed first and saved only once confirmed (F24). */
export async function addTimeOffAction(
  slug: string,
  staffId: string,
  form: FormData,
): Promise<TimeOffState> {
  try {
    const access = await actionAccess(slug, "staff");
    if (!UUID.safeParse(staffId).success || !mayEditSchedule(access, staffId, "timeOff"))
      return NOT_FOUND;
    return await withTenant(access.tenantId, async (tx) => {
      if (!(await staffExists(tx, staffId))) return NOT_FOUND;
      const [tenant] = await tx
        .select({ zone: tenants.timezone })
        .from(tenants)
        .where(eq(tenants.id, access.tenantId));
      const parsed = parseTimeOff(fieldsOf(form), tenant!.zone);
      if (!parsed.ok) return { ...CHECK, fieldErrors: parsed.fieldErrors };
      const r = await addTimeOff(tx, {
        tenantId: access.tenantId,
        staffId,
        value: parsed.value,
        confirmed: form.get("confirmed") === "yes",
      });
      if (!r.ok) {
        return {
          ok: false as const,
          code: "CONFLICTS",
          message:
            r.conflicts.length === 1
              ? "This time off overlaps a booking. Nothing is canceled: save it anyway and contact the client, or change the dates."
              : `This time off overlaps ${r.conflicts.length} bookings. Nothing is canceled: save it anyway and contact the clients, or change the dates.`,
          conflicts: r.conflicts,
        };
      }
      return {
        ok: true as const,
        message:
          r.kept === 0
            ? "Time off added."
            : `Time off added. ${r.kept === 1 ? "The booking it overlaps is" : `The ${r.kept} bookings it overlaps are`} still on the calendar.`,
      };
    });
  } catch (error) {
    return unexpected(error);
  }
}

export async function deleteTimeOffAction(
  slug: string,
  staffId: string,
  id: string,
): Promise<SaveState> {
  try {
    const access = await actionAccess(slug, "staff");
    if (!UUID.safeParse(staffId).success || !UUID.safeParse(id).success) return NOT_FOUND;
    if (!mayEditSchedule(access, staffId, "timeOff")) return NOT_FOUND;
    return await withTenant(access.tenantId, async (tx) => {
      const gone = await deleteTimeOff(tx, { id, staffId });
      return gone ? { ok: true as const, message: "Time off removed." } : NOT_FOUND;
    });
  } catch (error) {
    return unexpected(error);
  }
}
