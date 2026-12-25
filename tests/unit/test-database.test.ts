// @vitest-environment node
import { testDatabaseUrls } from "../test-database";

const url = (role: string, db: string) => `postgres://${role}:fake-pw@127.0.0.1:5433/${db}`;

describe("test database guard", () => {
  it("accepts a pair of URLs for a database ending in _test", () => {
    const r = testDatabaseUrls({
      DATABASE_URL: url("app", "slatehour_test"),
      DATABASE_ADMIN_URL: url("owner", "slatehour_test"),
    });
    expect(r.database).toBe("slatehour_test");
  });

  it.each(["slatehour", "slatehour_testing", "test_slatehour", "neondb"])("refuses %s", (db) => {
    expect(() =>
      testDatabaseUrls({ DATABASE_URL: url("app", db), DATABASE_ADMIN_URL: url("owner", db) }),
    ).toThrow(/must end in _test/);
  });

  it("refuses URLs for two different databases, or a missing one", () => {
    expect(() =>
      testDatabaseUrls({
        DATABASE_URL: url("app", "slatehour_test"),
        DATABASE_ADMIN_URL: url("owner", "slatehour"),
      }),
    ).toThrow(/same test database/);
    expect(() => testDatabaseUrls({ DATABASE_URL: url("app", "slatehour_test") })).toThrow(
      /must be set/,
    );
  });

  it("refuses app and owner URLs that reach different servers through query parameters", () => {
    expect(() =>
      testDatabaseUrls({
        DATABASE_URL: url("app", "slatehour_test"),
        DATABASE_ADMIN_URL: `${url("owner", "slatehour_test")}?host=remote.example`,
      }),
    ).toThrow(/same test database/);
    expect(() =>
      testDatabaseUrls({
        DATABASE_URL: url("app", "slatehour_test"),
        DATABASE_ADMIN_URL: `${url("owner", "slatehour_test")}?port=6000`,
      }),
    ).toThrow(/same test database/);
  });

  it("reports the database pg will open", () => {
    const r = testDatabaseUrls({
      DATABASE_URL: `${url("app", "slatehour_test")}?host=127.0.0.1`,
      DATABASE_ADMIN_URL: url("owner", "slatehour_test"),
    });
    expect(r.database).toBe("slatehour_test");
  });
});
