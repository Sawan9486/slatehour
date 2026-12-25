// @vitest-environment node
// Delivery rules (PRD F10.6): nothing is ever handed to a transport for a recipient
// other than OWNER_INBOX, and in outbox mode no transport is called at all.
import {
  deliverCopies,
  deliveryConfig,
  guardedSend,
  RecipientRefusedError,
  type Transport,
  type WrittenEmail,
} from "./send";

const OWNER = "dev-owner@example.com";
const copy = { fromName: "x", subject: "s", html: "<p>h</p>", text: "t", ics: null };
const written: WrittenEmail[] = [
  {
    id: "e1",
    email: {
      tenantId: "t",
      bookingId: "b",
      kind: "confirmed",
      toEmail: "lena.ortiz4@example.com",
      toName: "Lena Ortiz",
      rendered: { subject: "s", fromName: "f", html: "<p>h</p>", text: "t" },
      ics: "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n",
    },
  },
];

function spyTransport(): Transport & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    send: async (m) => {
      calls.push(m.to);
      return { id: `sent-${calls.length}` };
    },
  };
}

describe("deliveryConfig", () => {
  it("is outbox by default, and owner-copy only with OWNER_INBOX", () => {
    expect(deliveryConfig({ EMAIL_DELIVERY: "outbox" })).toEqual({ mode: "outbox" });
    expect(deliveryConfig({ EMAIL_DELIVERY: "owner-copy", OWNER_INBOX: OWNER })).toEqual({
      mode: "owner-copy",
      ownerInbox: OWNER,
    });
    expect(deliveryConfig({ EMAIL_DELIVERY: "owner-copy" })).toEqual({ mode: "outbox" });
  });
});

describe("guardedSend", () => {
  it("refuses any recipient other than OWNER_INBOX", async () => {
    const t = spyTransport();
    const config = { mode: "owner-copy" as const, ownerInbox: OWNER };
    for (const to of [
      "lena.ortiz4@example.com",
      "hello@juniper-row.example.com",
      `${OWNER}.evil.com`,
      "",
    ]) {
      await expect(guardedSend(t, config, { ...copy, to })).rejects.toBeInstanceOf(
        RecipientRefusedError,
      );
    }
    expect(t.calls).toEqual([]);
    expect(await guardedSend(t, config, { ...copy, to: " Dev-Owner@Example.com " })).toEqual({
      id: "sent-1",
    });
  });

  it("refuses everything in outbox mode, OWNER_INBOX included", async () => {
    const t = spyTransport();
    await expect(guardedSend(t, { mode: "outbox" }, { ...copy, to: OWNER })).rejects.toBeInstanceOf(
      RecipientRefusedError,
    );
    expect(t.calls).toEqual([]);
  });
});

describe("deliverCopies", () => {
  it("outbox: never calls the transport and records nothing", async () => {
    const t = spyTransport();
    const record = vi.fn();
    await deliverCopies(written, { mode: "outbox" }, t, record);
    expect(t.calls).toEqual([]);
    expect(record).not.toHaveBeenCalled();
  });

  it("owner-copy: sends the copy to OWNER_INBOX, never to the client, and records it", async () => {
    const t = spyTransport();
    const record = vi.fn(async () => {});
    await deliverCopies(written, { mode: "owner-copy", ownerInbox: OWNER }, t, record);
    expect(t.calls).toEqual([OWNER]);
    expect(record).toHaveBeenCalledWith("e1", "owner_copy", "sent-1");
  });

  it("owner-copy without a transport or with a failing one: nothing recorded, the row stays copy_failed", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const record = vi.fn();
    await deliverCopies(written, { mode: "owner-copy", ownerInbox: OWNER }, null, record);
    const failing: Transport = { send: async () => Promise.reject(new Error("down")) };
    await deliverCopies(written, { mode: "owner-copy", ownerInbox: OWNER }, failing, record);
    expect(record).not.toHaveBeenCalled();
    // Logged without the recipient or the contents.
    expect(errors.mock.calls.flat().join(" ")).not.toContain("lena");
    errors.mockRestore();
  });
});

describe("sign-in emails", () => {
  it("never go through the booking email path or email_log (PRD F12.1, F31.7)", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const dir = "src/lib/auth";
    for (const file of readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && !f.includes(".test."))) {
      const source = readFileSync(`${dir}/${file}`, "utf8");
      expect([file, /emailLog|email_log|@\/lib\/email\//.test(source)]).toEqual([file, false]);
    }
  });
});
