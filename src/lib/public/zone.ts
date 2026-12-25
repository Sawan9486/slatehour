// Plain names for time zones on booking pages: "Central Time (Austin)" (DESIGN.md section 7).

/** "Central Time", "Pacific Time", or the zone's own short name where there is no generic one. */
export function zoneName(zone: string, at: Date = new Date(0)): string {
  const part = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longGeneric" })
    .formatToParts(at)
    .find((p) => p.type === "timeZoneName");
  return part?.value ?? zone;
}

/** "Central Time (Austin)": the zone plus the business's city, so "Central" has a place. */
export function zoneLabel(zone: string, city?: string): string {
  return city ? `${zoneName(zone)} (${city})` : zoneName(zone);
}
