import { parseAvailabilityParams } from "./params";

const SERVICE = "6b0c2a8e-1f4d-4c1a-9a51-6d2b7e3f9c10";
const STAFF = "0f9e8d7c-6b5a-4c3d-8e2f-1a0b9c8d7e6f";

const parse = (query: string) => parseAvailabilityParams(new URLSearchParams(query));
const errors = (query: string) => {
  const r = parse(query);
  if (r.ok) throw new Error("expected errors");
  return r.fieldErrors;
};

describe("parseAvailabilityParams", () => {
  it("accepts a full query and defaults staff to any", () => {
    expect(parse(`serviceId=${SERVICE}&from=2026-05-11&to=2026-05-24`)).toEqual({
      ok: true,
      params: { serviceId: SERVICE, staffId: "any", from: "2026-05-11", to: "2026-05-24" },
    });
    expect(
      parse(`serviceId=${SERVICE}&staffId=${STAFF}&from=2026-05-11&to=2026-05-11&tz=Asia/Kolkata`),
    ).toEqual({
      ok: true,
      params: {
        serviceId: SERVICE,
        staffId: STAFF,
        from: "2026-05-11",
        to: "2026-05-11",
        tz: "Asia/Kolkata",
      },
    });
    expect(parse(`serviceId=${SERVICE}&staffId=any&from=2026-05-11&to=2026-05-11`).ok).toBe(true);
  });

  it("says what is missing", () => {
    expect(Object.keys(errors(""))).toEqual(["serviceId", "from", "to"]);
    expect(errors("")).toMatchObject({ from: ["Required: YYYY-MM-DD."] });
  });

  it.each([
    ["serviceId=not-a-uuid&from=2026-05-11&to=2026-05-11", "serviceId"],
    [`serviceId=${SERVICE}&staffId=someone&from=2026-05-11&to=2026-05-11`, "staffId"],
    [`serviceId=${SERVICE}&from=2026-5-11&to=2026-05-11`, "from"],
    [`serviceId=${SERVICE}&from=2026-02-30&to=2026-05-11`, "from"],
    [`serviceId=${SERVICE}&from=2026-05-11&to=2026-05-10`, "to"],
    [`serviceId=${SERVICE}&from=2026-05-11&to=2026-05-25`, "to"],
    [`serviceId=${SERVICE}&from=2026-05-11&to=2026-05-11&tz=Mars/Base`, "tz"],
    [`serviceId=${SERVICE}&from=2026-05-11&to=2026-05-11&tz=${"A".repeat(65)}`, "tz"],
    [`serviceId=${SERVICE}&from=1999-12-31&to=2000-01-01`, "from"],
    [`serviceId=${SERVICE}&from=2100-12-31&to=2101-01-01`, "to"],
  ])("refuses %s", (query, field) => {
    expect(Object.keys(errors(query))).toEqual([field]);
  });

  it("allows exactly 14 days, across a month end", () => {
    expect(parse(`serviceId=${SERVICE}&from=2026-05-25&to=2026-06-07`).ok).toBe(true);
  });

  it("refuses unknown and repeated parameters", () => {
    expect(errors(`serviceId=${SERVICE}&from=2026-05-11&to=2026-05-11&x=1&y=2`)).toEqual({
      x: ["Unknown parameter."],
      y: ["Unknown parameter."],
    });
    expect(errors(`serviceId=${SERVICE}&from=2026-05-11&from=2026-05-12&to=2026-05-12`)).toEqual({
      from: ["Give this once."],
    });
  });

  it.each([
    ["9999-12-31", "9999-12-31"],
    ["9999-12-20", "9999-12-30"],
    ["0000-01-01", "0000-01-02"],
    ["0001-01-01", "0001-01-02"],
  ])("refuses far-off years: %s to %s", (from, to) => {
    const e = errors(`serviceId=${SERVICE}&from=${from}&to=${to}`);
    expect(e.from).toEqual(["Use a year from 2000 to 2100."]);
    expect(e.to).toEqual(["Use a year from 2000 to 2100."]);
  });

  it("allows the first and last days of 2000 to 2100", () => {
    expect(parse(`serviceId=${SERVICE}&from=2000-01-01&to=2000-01-01`).ok).toBe(true);
    expect(parse(`serviceId=${SERVICE}&from=2100-12-31&to=2100-12-31`).ok).toBe(true);
  });

  it.each(["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf"])(
    "refuses %s as an unknown parameter, given once or twice",
    (name) => {
      const base = `serviceId=${SERVICE}&from=2026-05-11&to=2026-05-11`;
      for (const query of [`${base}&${name}=1`, `${base}&${name}=1&${name}=2`]) {
        const e = errors(query);
        expect(Object.keys(e)).toEqual([name]);
        expect(Object.getOwnPropertyDescriptor(e, name)?.value).toEqual(["Unknown parameter."]);
        expect(JSON.parse(JSON.stringify(e))).toEqual(
          JSON.parse(`{"${name}":["Unknown parameter."]}`),
        );
      }
    },
  );
});
