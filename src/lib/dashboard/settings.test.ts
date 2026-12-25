import { ACCENT_MIN_CONTRAST, accentContrast, passingAccent } from "@/lib/tenant-colors";
import { tenantCopy } from "@/lib/tenancy/copy";
import { parseSettings } from "./settings";

const hex = (v: string) => `#${v}`;
const good = {
  phone: "(512) 555-0147",
  line1: "2213 Pennant Street",
  line2: "",
  city: "Austin",
  region: "tx",
  postal: "78702",
  intro: "A small  salon.\nIn an old house.",
  accentHex: hex("B43B28"),
  cancellationWindowHours: "24",
  minNoticeMinutes: "120",
  horizonDays: "60",
};

describe("parseSettings (F17)", () => {
  it("tidies what was typed", () => {
    expect(parseSettings(good)).toEqual({
      ok: true,
      value: {
        phone: "+15125550147",
        address: {
          line1: "2213 Pennant Street",
          city: "Austin",
          region: "TX",
          postal: "78702",
          country: "US",
        },
        intro: "A small salon. In an old house.",
        accentHex: hex("b43b28"),
        cancellationWindowHours: 24,
        minNoticeMinutes: 120,
        horizonDays: 60,
      },
    });
    expect(parseSettings({ ...good, phone: "", accentHex: "0f6e6a" })).toMatchObject({
      ok: true,
      value: { phone: null, accentHex: hex("0f6e6a") },
    });
  });

  it.each([
    ["phone", "555-0147"],
    ["phone", "call me"],
    ["line1", ""],
    ["city", " "],
    ["region", "ZZ"],
    ["postal", "7870"],
    ["intro", "x".repeat(401)],
    ["accentHex", "red"],
    ["accentHex", `${hex("000000")};background:url(//evil.example)`],
    ["cancellationWindowHours", "337"],
    ["cancellationWindowHours", "-1"],
    ["cancellationWindowHours", "1.5"],
    ["minNoticeMinutes", "99999"],
    ["horizonDays", "0"],
  ])("refuses %s = %j next to its field", (field, value) => {
    const r = parseSettings({ ...good, [field]: value });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.fieldErrors)).toEqual([field]);
  });
});

describe("the accent's contrast (F17.2)", () => {
  it("offers the closest darker shade that passes on the page color", () => {
    for (const light of ["ffb52e", "c2412d", "5f86e0", "ff0000", "ffffff", "00ff00", "777777"]) {
      const suggestion = passingAccent(hex(light));
      if (accentContrast(hex(light)) >= ACCENT_MIN_CONTRAST) {
        expect(suggestion, light).toBeNull();
        continue;
      }
      expect(accentContrast(suggestion!), light).toBeGreaterThanOrEqual(ACCENT_MIN_CONTRAST);
      // The closest one: barely over, not simply dark.
      expect(accentContrast(suggestion!), light).toBeLessThan(ACCENT_MIN_CONTRAST + 0.15);
      expect(parseSettings({ ...good, accentHex: hex(light) })).toMatchObject({
        ok: false,
        suggestion,
        fieldErrors: { accentHex: expect.stringContaining(suggestion!) },
      });
      // What is offered is accepted.
      expect(parseSettings({ ...good, accentHex: suggestion! }).ok).toBe(true);
    }
  });
});

describe("the policy line follows the window", () => {
  it("in each business's voice", () => {
    expect(tenantCopy("juniper-row", 24).policyLine).toBe(
      "Need to move your appointment? Do it here up to 24 hours before. After that, give us a call.",
    );
    expect(tenantCopy("stonecrop", 48).policyLine).toBe(
      "Please give us 48 hours' notice to change or cancel. Inside 48 hours, call the front desk.",
    );
    expect(tenantCopy("stonecrop", 1).policyLine).toContain("1 hour's notice");
    for (const slug of ["juniper-row", "stonecrop", "other"]) {
      expect(tenantCopy(slug, 0).policyLine).toContain("any time before");
      expect(tenantCopy(slug, 12).policyLine).toContain("12 hours");
    }
  });
});
