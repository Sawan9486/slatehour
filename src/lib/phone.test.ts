import { formatUsPhone } from "./phone";

it("formats a US E.164 number and leaves others alone", () => {
  expect(formatUsPhone("+15125550147")).toBe("(512) 555-0147");
  expect(formatUsPhone("+442071234567")).toBe("+442071234567");
});
