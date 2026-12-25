// @vitest-environment node
import { BOOKING_LIMIT, ipKey, windowStart } from "./rate-limit";

describe("rate limit keys and windows", () => {
  it("hashes the address, never keeps it, and puts unknown addresses in one bucket", () => {
    const key = ipKey(BOOKING_LIMIT, "203.0.113.7");
    expect(key).toMatch(/^book:[A-Za-z0-9_-]{43}$/);
    expect(key).not.toContain("203.0.113.7");
    expect(ipKey(BOOKING_LIMIT, "203.0.113.8")).not.toBe(key);
    expect(ipKey(BOOKING_LIMIT, null)).toBe("book:unknown");
  });

  it("starts windows on the hour", () => {
    expect(windowStart(new Date("2026-05-12T10:59:59Z"), BOOKING_LIMIT.windowMs)).toEqual(
      new Date("2026-05-12T10:00:00Z"),
    );
  });
});
