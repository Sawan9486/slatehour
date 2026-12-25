// @vitest-environment node
import { roleProblems, UnsafeDatabaseRoleError } from "./role-guard";

describe("roleProblems", () => {
  const safe = { superuser: false, bypassRls: false, ownsTables: false };
  it("is empty for a plain app role", () => {
    expect(roleProblems(safe)).toEqual([]);
  });
  it("names each way around row security", () => {
    expect(roleProblems({ ...safe, superuser: true })).toEqual(["is a superuser"]);
    expect(roleProblems({ ...safe, bypassRls: true })).toEqual(["has BYPASSRLS"]);
    expect(roleProblems({ superuser: true, bypassRls: true, ownsTables: true })).toHaveLength(3);
  });
  it("the error says why and doesn't include a URL", () => {
    const e = new UnsafeDatabaseRoleError(["has BYPASSRLS"]);
    expect(e.message).toMatch(/^Refusing to serve: the DATABASE_URL role has BYPASSRLS/);
    expect(e.message).not.toMatch(/postgres:\/\//);
  });
});
