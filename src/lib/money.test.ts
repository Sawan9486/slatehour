import { formatCents } from "./money";

describe("formatCents", () => {
  it("formats whole dollars without cents", () => {
    expect(formatCents(8500)).toBe("$85");
    expect(formatCents(0)).toBe("$0");
    expect(formatCents(500000)).toBe("$5,000");
  });

  it("keeps cents when there are any", () => {
    expect(formatCents(2950)).toBe("$29.50");
  });

  it("refuses fractional cents", () => {
    expect(() => formatCents(10.5)).toThrow();
  });
});
