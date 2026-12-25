// Business details, accent and booking policy (PRD F17, F8.3): the form's rules as a pure parser,
// and the save. The database has the same limits as check constraints; these put a plain sentence
// next to the field. The name, web address, time zone and currency aren't editable: the app role
// may change the first and none of the rest, and the PRD lists none of them.

import { eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { tenants, type Address } from "@/lib/db/schema";
import { parseUsPhone } from "@/lib/phone";
import { passingAccent, safeAccentHex } from "@/lib/tenant-colors";
import { accentMessage } from "./accent-message";
import type { Fields, Parsed } from "./forms";

export type SettingsInput = {
  phone: string | null;
  address: Address;
  intro: string;
  accentHex: string;
  cancellationWindowHours: number;
  minNoticeMinutes: number;
  horizonDays: number;
};

/** Choices for "How soon can someone book?", in minutes. */
export const NOTICE_CHOICES: { minutes: number; label: string }[] = [
  { minutes: 0, label: "Right up to the start" },
  { minutes: 30, label: "30 minutes ahead" },
  { minutes: 60, label: "1 hour ahead" },
  { minutes: 120, label: "2 hours ahead" },
  { minutes: 240, label: "4 hours ahead" },
  { minutes: 720, label: "12 hours ahead" },
  { minutes: 1440, label: "1 day ahead" },
  { minutes: 2880, label: "2 days ahead" },
];

const US_REGIONS = new Set(
  (
    "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ " +
    "NM NY NC ND OH OK OR PA PR RI SC SD TN TX UT VT VA WA WV WI WY"
  ).split(" "),
);

/** One line of text: no control characters, spaces tidied. */
const line = (v: string | undefined) => (v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim();

const whole = (v: string | undefined, min: number, max: number): number | null => {
  const s = (v ?? "").trim();
  const n = /^\d{1,5}$/.test(s) ? Number(s) : NaN;
  return n >= min && n <= max ? n : null;
};

export function parseSettings(
  f: Fields,
): Parsed<SettingsInput> | { ok: false; fieldErrors: Record<string, string>; suggestion?: string } {
  const e: Record<string, string> = {};
  let suggestion: string | undefined;

  const typed = line(f.phone);
  const phone = typed === "" ? null : parseUsPhone(typed);
  if (typed !== "" && !phone) e.phone = "Enter a US phone number, such as (512) 555-0147.";

  const line1 = line(f.line1);
  if (line1.length < 3 || line1.length > 80) e.line1 = "Enter the street address.";
  const line2 = line(f.line2);
  if (line2.length > 80) e.line2 = "Keep this to 80 characters.";
  const city = line(f.city);
  if (city.length < 2 || city.length > 60) e.city = "Enter the city.";
  const region = line(f.region).toUpperCase();
  if (!US_REGIONS.has(region)) e.region = "Enter two letters, such as TX.";
  const postal = line(f.postal);
  if (!/^\d{5}(-\d{4})?$/.test(postal)) e.postal = "Enter a ZIP code.";

  // Kept as one paragraph: that is how the page shows it.
  const intro = line(f.intro).replace(/\s+/g, " ");
  if (intro.length > 400) e.intro = "Keep the intro to 400 characters.";

  const color = line(f.accentHex);
  const accentHex = safeAccentHex(color.startsWith("#") ? color : `#${color}`);
  if (!accentHex) {
    e.accentHex = "Enter a color as # and six characters, 0 to 9 and A to F.";
  } else {
    suggestion = passingAccent(accentHex) ?? undefined;
    if (suggestion) e.accentHex = accentMessage(suggestion);
  }

  const window = whole(f.cancellationWindowHours, 0, 336);
  if (window === null) e.cancellationWindowHours = "Enter 0 to 336 hours (14 days).";
  const notice = whole(f.minNoticeMinutes, 0, 10_080);
  if (notice === null) e.minNoticeMinutes = "Choose one of these.";
  const horizon = whole(f.horizonDays, 1, 365);
  if (horizon === null) e.horizonDays = "Enter 1 to 365 days.";

  if (Object.keys(e).length > 0) return { ok: false, fieldErrors: e, suggestion };
  return {
    ok: true,
    value: {
      phone,
      address: { line1, ...(line2 ? { line2 } : {}), city, region, postal, country: "US" },
      intro,
      accentHex: accentHex!,
      cancellationWindowHours: window!,
      minNoticeMinutes: notice!,
      horizonDays: horizon!,
    },
  };
}

/** Saves to the business of this withTenant transaction; row security allows no other. */
export async function saveSettings(
  tx: Tx,
  tenantId: string,
  value: SettingsInput,
  now: Date,
): Promise<boolean> {
  const rows = await tx
    .update(tenants)
    .set({ ...value, updatedAt: now })
    .where(eq(tenants.id, tenantId))
    .returning({ id: tenants.id });
  return rows.length === 1;
}

export type SettingsRow = SettingsInput & { logoUrl: string | null; coverUrl: string | null };

export async function loadSettings(tx: Tx, tenantId: string): Promise<SettingsRow | null> {
  const [row] = await tx
    .select({
      phone: tenants.phone,
      address: tenants.address,
      intro: tenants.intro,
      accentHex: tenants.accentHex,
      cancellationWindowHours: tenants.cancellationWindowHours,
      minNoticeMinutes: tenants.minNoticeMinutes,
      horizonDays: tenants.horizonDays,
      logoUrl: tenants.logoUrl,
      coverUrl: tenants.coverUrl,
    })
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  return row ?? null;
}
