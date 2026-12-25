import { RESERVED_SLUGS, slugProblem } from "./slug";

describe("tenant slugs", () => {
  it.each(["juniper-row", "stonecrop", "abc", "a1-b2", "x".repeat(40)])("accepts %s", (s) => {
    expect(slugProblem(s)).toBeNull();
  });

  it.each(["ab", "x".repeat(41), "Juniper", "juniper_row", "juniper row", "", "café", "../x"])(
    "rejects %j as malformed",
    (s) => {
      expect(slugProblem(s)).toBe("format");
    },
  );

  it("rejects every reserved slug (PRD F1.4)", () => {
    expect([...RESERVED_SLUGS].sort()).toEqual(
      ["admin", "api", "app", "b", "dashboard", "m", "signin", "styleguide", "www"].sort(),
    );
    for (const s of RESERVED_SLUGS) expect(slugProblem(s)).not.toBeNull();
    expect(slugProblem("dashboard")).toBe("reserved");
    expect(slugProblem("styleguide")).toBe("reserved");
  });
});
