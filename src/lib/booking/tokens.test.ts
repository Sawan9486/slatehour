// @vitest-environment node
import { hashManageToken, newManageToken, unusableTokenHash } from "./tokens";

describe("manage tokens", () => {
  it("are 32 random bytes in base64url, different every time", () => {
    const a = newManageToken();
    const b = newManageToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(a, "base64url")).toHaveLength(32);
    expect(a).not.toBe(b);
  });

  it("hash to a peppered SHA-256: same token and pepper, same hash; either changes it", () => {
    const token = newManageToken();
    const h = hashManageToken(token, "fake-pepper-one");
    expect(h).toHaveLength(32);
    expect(hashManageToken(token, "fake-pepper-one")).toEqual(h);
    expect(hashManageToken(token, "fake-pepper-two")).not.toEqual(h);
    expect(hashManageToken(newManageToken(), "fake-pepper-one")).not.toEqual(h);
    // The token itself is never part of the stored value.
    expect(h.toString("base64url")).not.toContain(token);
  });

  it("an unusable hash is 32 bytes and new every time", () => {
    const a = unusableTokenHash();
    expect(a).toHaveLength(32);
    expect(unusableTokenHash()).not.toEqual(a);
  });
});
