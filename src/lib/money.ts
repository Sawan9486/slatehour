const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const usdWhole = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

/** Formats integer cents as US dollars. Whole-dollar amounts drop the cents ("$85", "$29.50"). */
export function formatCents(cents: number): string {
  if (!Number.isInteger(cents)) throw new Error("Money must be integer cents");
  return cents % 100 === 0 ? usdWhole.format(cents / 100) : usd.format(cents / 100);
}
