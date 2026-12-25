// Sample brands and appointments for the email tests and /styleguide, from the demo tenants.

import { addressLine } from "@/lib/public/address";
import { zoneLabel } from "@/lib/public/zone";
import { JUNIPER, STONECROP, type TenantDef } from "@/lib/seed/data";
import { tenantCopy } from "@/lib/tenancy/copy";
import type { Appointment, EmailBrand } from "./content";

export function brandOf(def: TenantDef): EmailBrand {
  const copy = tenantCopy(def.slug, def.cancellationWindowHours);
  return {
    slug: def.slug,
    name: def.name,
    accentHex: def.accentHex,
    phone: def.phone,
    email: def.email,
    addressLine: addressLine(def.address),
    zoneLabel: zoneLabel(def.timezone, def.address.city),
    timezone: def.timezone,
    policyLine: copy.policyLine,
    arrivalLine: copy.arrivalLine,
  };
}

export const SAMPLE_BRANDS = { "juniper-row": brandOf(JUNIPER), stonecrop: brandOf(STONECROP) };

export const SAMPLE_APPOINTMENTS: Record<keyof typeof SAMPLE_BRANDS, Appointment> = {
  "juniper-row": {
    serviceName: "Balayage",
    staffName: "Marisol",
    start: new Date("2026-05-14T15:30:00Z"),
    end: new Date("2026-05-14T18:30:00Z"),
    clientZone: "America/Los_Angeles",
    priceCents: 24500,
    depositCents: 6000,
    depositStatus: "pending",
  },
  stonecrop: {
    serviceName: "Initial evaluation",
    staffName: "Hannah",
    start: new Date("2026-05-14T16:00:00Z"),
    end: new Date("2026-05-14T17:00:00Z"),
    clientZone: null,
    priceCents: 16000,
    depositCents: 0,
    depositStatus: "none",
  },
};

export const SAMPLE_LINKS = (slug: string) => ({
  manage: `http://localhost:3200/b/${slug}/m/sample-token-not-real`,
  bookAgain: `http://localhost:3200/b/${slug}`,
  dashboard: "http://localhost:3200/dashboard",
});
