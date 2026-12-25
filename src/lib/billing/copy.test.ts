import { fullDate, invoiceHref, testCheckoutNote } from "./copy";

describe("billing copy", () => {
  it("explains the test bill from the configured currency", () => {
    expect(testCheckoutNote("INR")).toContain("the test bill is in Indian rupees");
    expect(testCheckoutNote("USD")).not.toMatch(/rupee/);
    for (const c of ["INR", "USD"])
      expect(testCheckoutNote(c)).toContain("No real money is taken.");
  });
  it("links only to Razorpay's own invoice pages", () => {
    expect(invoiceHref("https://rzp.io/i/abc")).toBe("https://rzp.io/i/abc");
    expect(invoiceHref("https://invoices.razorpay.com/x")).toBe("https://invoices.razorpay.com/x");
    for (const bad of [
      null,
      "",
      "javascript:alert(1)",
      "http://rzp.io/i/abc",
      "https://rzp.io.evil.example/i",
      "https://notrzp.io/i",
    ]) {
      expect(invoiceHref(bad)).toBeNull();
    }
  });
  it("writes dates in the business's zone, with the year", () => {
    expect(fullDate(new Date("2027-01-01T03:00:00Z"), "America/Chicago")).toBe("December 31, 2026");
  });
});
