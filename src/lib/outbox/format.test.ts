// @vitest-environment node
import { ago, eventTime, isLate, sentAt } from "./format";
import { likePattern, parseKind } from "./queries";

const at = new Date("2026-05-12T15:42:00Z");

describe("outbox formatting", () => {
  it("dates in the business's zone", () => {
    expect(sentAt(at, "America/Chicago")).toBe("Tue, May 12, 2026, 10:42 AM CDT");
    expect(eventTime(at, "America/Los_Angeles")).toBe("Tue, May 12, 8:42 AM PDT");
  });

  it("ago", () => {
    const now = (m: number) => new Date(at.getTime() + m * 60_000);
    expect(ago(at, now(0))).toBe("just now");
    expect(ago(at, now(14))).toBe("14 min ago");
    expect(ago(at, now(180))).toBe("3 h ago");
    expect(ago(at, now(60 * 72))).toBe("3 days ago");
    expect(ago(now(5), at)).toBe("just now");
  });

  it("late after 12 hours (hourly) or 26 hours (nightly)", () => {
    const later = (h: number) => new Date(at.getTime() + h * 3_600_000);
    expect(isLate("reminders", at, later(8))).toBe(false);
    expect(isLate("expire-holds", at, later(12.1))).toBe(true);
    expect(isLate("reset-demo", at, later(25))).toBe(false);
    expect(isLate("reset-demo", at, later(27))).toBe(true);
  });

  it("search text is matched literally", () => {
    expect(likePattern("50%_off\\")).toBe("%50\\%\\_off\\\\%");
    expect(parseKind("reminder")).toBe("reminder");
    expect(parseKind("magic_link")).toBeUndefined();
  });
});
