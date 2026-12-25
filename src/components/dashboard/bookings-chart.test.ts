import { chartTop } from "./bookings-chart";

describe("chartTop", () => {
  it("rounds the highest day up to an even top", () => {
    expect([0, 3, 4, 5, 9, 11, 17, 21, 38, 45, 51, 99, 101].map(chartTop)).toEqual([
      4, 4, 4, 5, 10, 20, 20, 40, 40, 50, 100, 100, 200,
    ]);
  });
});
