// Dates and times in the outbox, in the business's zone.

/** "Tue, May 12, 2026, 10:42 AM CDT": the Date line of an email. */
export function sentAt(at: Date, zone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(at);
}

/** "Tue, May 12, 11:15 AM CDT": a calendar event's start or end. */
export function eventTime(at: Date, zone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(at);
}

/** "14 min ago", "3 h ago", "2 days ago". */
export function ago(then: Date, now: Date): string {
  const minutes = Math.max(0, Math.round((now.getTime() - then.getTime()) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

/**
 * The nightly reset is late after 26 hours. The others are asked for every hour, but GitHub starts
 * free schedules when it has room, sometimes 8 hours apart, so they count as late only after 12.
 */
export function isLate(job: string, last: Date, now: Date): boolean {
  const limitHours = job === "reset-demo" ? 26 : 12;
  return now.getTime() - last.getTime() > limitHours * 3_600_000;
}

/** What to say after "ran 14 min ago": how many reminders went, or that the run failed. */
export function runDetail(
  job: string,
  last: { ok: boolean | null; processed: number },
): string | undefined {
  if (last.ok === false) return "failed; the next run tries again";
  return job === "reminders" && last.ok ? `${last.processed} sent` : undefined;
}
