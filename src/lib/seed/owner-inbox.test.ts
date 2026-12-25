import { DEMO_ACCOUNTS } from "@/lib/auth/demo-accounts";
import { OwnerInboxError, parseOwnerInbox } from "./owner-inbox";

describe("parseOwnerInbox", () => {
  it("is null when OWNER_INBOX is unset or blank", () => {
    expect(parseOwnerInbox(undefined)).toBeNull();
    expect(parseOwnerInbox(null)).toBeNull();
    expect(parseOwnerInbox("")).toBeNull();
    expect(parseOwnerInbox("  \t")).toBeNull();
  });

  it("trims and lower-cases a valid address", () => {
    expect(parseOwnerInbox("  Fake.Owner@Example.COM ")).toBe("fake.owner@example.com");
  });

  it.each(["not-an-email", "a@b", "two@@example.com", `${"x".repeat(250)}@example.com`])(
    "refuses %s",
    (raw) => {
      expect(() => parseOwnerInbox(raw)).toThrow(OwnerInboxError);
    },
  );

  it("refuses the demo accounts' addresses, in any case", () => {
    for (const a of Object.values(DEMO_ACCOUNTS)) {
      expect(() => parseOwnerInbox(a.email.toUpperCase())).toThrow(/demo accounts/);
    }
  });
});
