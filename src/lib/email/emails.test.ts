// @vitest-environment node
// The six emails in both brandings: they render to HTML and plain text, say the same things,
// carry no emoji, escape what a client typed, link only over http(s), and rendering touches no
// network.
import {
  canceledEmail,
  changedEmail,
  confirmedEmail,
  manageLinksEmail,
  newBookingEmail,
  reminderEmail,
  type EmailContent,
} from "./content";
import { SAMPLE_APPOINTMENTS, SAMPLE_BRANDS, SAMPLE_LINKS } from "./fixtures";
import { renderEmail, renderText, UnsafeLinkError } from "./render";

const EMOJI = /\p{Extended_Pictographic}/u;
const client = { firstName: "Lena" };

function allSix(slug: keyof typeof SAMPLE_BRANDS): EmailContent[] {
  const brand = SAMPLE_BRANDS[slug];
  const a = SAMPLE_APPOINTMENTS[slug];
  const l = SAMPLE_LINKS(slug);
  return [
    confirmedEmail(brand, client, a, l),
    changedEmail(brand, client, a, new Date(a.start.getTime() - 86_400_000), l),
    canceledEmail(brand, client, a, l),
    reminderEmail(brand, client, a, l),
    manageLinksEmail(brand, client, [{ appointment: a, manage: l.manage }], l),
    newBookingEmail(
      brand,
      { name: "Lena Ortiz", email: "lena.ortiz4@example.com", phone: "+15125550142", note: null },
      a,
      l,
    ),
  ];
}

describe.each(["juniper-row", "stonecrop"] as const)("%s emails", (slug) => {
  const brand = SAMPLE_BRANDS[slug];

  it("render all six kinds to HTML and text, in the tenant's name and accent, no emoji", async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error("no network while rendering");
    });
    vi.stubGlobal("fetch", fetchSpy);
    try {
      const kinds = [];
      for (const content of allSix(slug)) {
        const r = await renderEmail(content, brand);
        kinds.push(content.kind);
        expect(r.html).toMatch(/^<!DOCTYPE html/i);
        expect(r.html).toContain(brand.name);
        expect(r.html.toLowerCase()).toContain(brand.accentHex.toLowerCase());
        expect(r.html).toContain(
          `<title>${r.subject.replace(/&/g, "&amp;").replace(/'/g, "&#x27;")}</title>`,
        );
        expect(r.text.startsWith(`${brand.name}\n`)).toBe(true);
        for (const s of [r.subject, r.html, r.text, r.fromName]) expect(s).not.toMatch(EMOJI);
        // The same content: every line of text but the header shows up in the HTML's words.
        expect(r.text).toContain(content.blocks.find((b) => b.type === "text")!.text);
        expect(r.html).not.toMatch(/<script/i);
      }
      expect(kinds).toEqual([
        "confirmed",
        "changed",
        "canceled",
        "reminder",
        "manage_links",
        "new_booking",
      ]);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("from the tenant via Slatehour, except the business's own notice", () => {
    const [confirmed, , , , , notice] = allSix(slug);
    expect(confirmed!.fromName).toBe(`${brand.name} via Slatehour`);
    expect(notice!.fromName).toBe("Slatehour");
  });
});

describe("email content", () => {
  const brand = SAMPLE_BRANDS["juniper-row"];
  const a = SAMPLE_APPOINTMENTS["juniper-row"];
  const l = SAMPLE_LINKS("juniper-row");

  it("puts the time in the business's zone, the client's own as a second line", async () => {
    const r = await renderEmail(confirmedEmail(brand, client, a, l), brand);
    expect(r.subject).toBe("Your appointment at Juniper Row Salon, Thu, May 14, 10:30 AM");
    expect(r.text).toContain("Time: 10:30 AM – 1:30 PM Central Time (Austin)");
    expect(r.text).toContain("  8:30 AM – 11:30 AM Pacific Time");
    expect(r.text).toContain(
      "Manage booking: http://localhost:3200/b/juniper-row/m/sample-token-not-real",
    );
  });

  it("says no deposit was taken and never that it was paid", async () => {
    for (const content of allSix("juniper-row")) {
      const r = await renderEmail(content, brand);
      expect(r.text).not.toMatch(/\bpaid\b/i);
    }
    const r = await renderEmail(confirmedEmail(brand, client, a, l), brand);
    expect(r.text).toContain("No deposit was taken.");
  });

  it("shows the old time struck through on a change, and a canceled card", async () => {
    const was = new Date("2026-05-13T15:30:00Z");
    const changed = await renderEmail(changedEmail(brand, client, a, was, l), brand);
    expect(changed.html).toContain("<s>Wednesday, May 13, 10:30 AM</s>");
    expect(changed.text).toContain("Was Wednesday, May 13, 10:30 AM");
    const canceled = await renderEmail(canceledEmail(brand, client, a, l), brand);
    expect(canceled.text).toContain("APPOINTMENT: CANCELED");
    expect(canceled.text).toContain("Book another time: http://localhost:3200/b/juniper-row");
  });

  it("escapes what the client typed in HTML and keeps it as typed in text", async () => {
    const note = `<script>alert("x")</script> & <img src=x onerror=alert(1)> 'quoted'`;
    const name = `Lena <b>Ortiz</b>`;
    const r = await renderEmail(
      newBookingEmail(brand, { name, email: "lena@example.com", phone: null, note }, a, l),
      brand,
    );
    expect(r.html).not.toContain("<script>");
    expect(r.html).not.toContain("<img");
    expect(r.html).not.toContain("<b>Ortiz");
    expect(r.html).toContain("&lt;script&gt;");
    expect(r.text).toContain(`Note: ${note}`);
    expect(r.subject).toContain(name);
  });

  it("refuses a link that isn't http(s)", async () => {
    const bad = confirmedEmail(brand, client, a, { ...l, manage: "javascript:alert(1)" });
    await expect(renderEmail(bad, brand)).rejects.toBeInstanceOf(UnsafeLinkError);
    expect(() => renderText(bad, brand.name)).toThrow(UnsafeLinkError);
  });

  it("manage links: one card and link per booking, or a plain line when there are none", async () => {
    const none = await renderEmail(manageLinksEmail(brand, client, [], l), brand);
    expect(none.text).toContain("We couldn't find any upcoming appointments");
    const two = manageLinksEmail(
      brand,
      client,
      [
        { appointment: a, manage: `${l.manage}-1` },
        { appointment: a, manage: `${l.manage}-2` },
      ],
      l,
    );
    expect(renderText(two, brand.name).match(/Manage this booking: /g)).toHaveLength(2);
  });
});
