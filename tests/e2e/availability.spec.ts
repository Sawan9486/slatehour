// The availability route through the production server: wiring, headers and refusals. The engine
// and the loader have their own unit and integration tests; this checks the real route answers.
import { expect, test } from "@playwright/test";
import { DateTime } from "luxon";
import { stableUuid } from "../../src/lib/seed/random";

const WOMENS_CUT = stableUuid("juniper-row/service/womens-cut");
const STONECROP_SERVICE = stableUuid("stonecrop/service/initial-eval");
// The server reads the real clock: ask for days a week from now, inside the 60-day horizon.
const from = DateTime.now().setZone("America/Chicago").plus({ days: 7 }).toISODate()!;
const to = DateTime.fromISO(from).plus({ days: 6 }).toISODate()!;

test("answers with Juniper Row's slots, on the quarter hours, cached 30 seconds", async ({
  request,
}) => {
  const r = await request.get(
    `/api/t/juniper-row/availability?serviceId=${WOMENS_CUT}&from=${from}&to=${to}`,
  );
  expect(r.status()).toBe(200);
  expect(r.headers()["cache-control"]).toBe("public, max-age=0, s-maxage=30");
  const body = (await r.json()) as {
    timezone: string;
    slots: { start: string; end: string; staffId: string; staffName: string }[];
  };
  expect(body.timezone).toBe("America/Chicago");
  expect(body.slots.length).toBeGreaterThan(20);
  for (const s of body.slots) {
    expect(s.start).toMatch(/T\d{2}:(00|15|30|45):00\.000-0[56]:00$/);
    expect(s.start.slice(0, 10) >= from && s.start.slice(0, 10) <= to).toBe(true);
  }
  expect(new Set(body.slots.map((s) => s.start)).size).toBe(body.slots.length);
});

test("shows the same slots with Kolkata offsets", async ({ request }) => {
  const r = await request.get(
    `/api/t/juniper-row/availability?serviceId=${WOMENS_CUT}&from=${from}&to=${from}&tz=Asia/Kolkata`,
  );
  const body = (await r.json()) as { timezone: string; slots: { start: string }[] };
  expect(body.timezone).toBe("Asia/Kolkata");
  for (const s of body.slots) expect(s.start).toMatch(/\+05:30$/);
});

test("refuses unknown tenants, foreign services, bad parameters and other methods", async ({
  request,
}) => {
  const q = `serviceId=${WOMENS_CUT}&from=${from}&to=${to}`;
  const unknown = await request.get(`/api/t/no-such-business/availability?${q}`);
  expect([unknown.status(), unknown.headers()["cache-control"]]).toEqual([404, "no-store"]);

  const foreign = await request.get(
    `/api/t/juniper-row/availability?serviceId=${STONECROP_SERVICE}&from=${from}&to=${to}`,
  );
  expect(foreign.status()).toBe(404);

  const bad = await request.get(
    `/api/t/juniper-row/availability?serviceId=x&from=${from}&to=${to}`,
  );
  expect(bad.status()).toBe(400);
  expect(await bad.json()).toMatchObject({
    error: "VALIDATION",
    fieldErrors: { serviceId: [expect.any(String)] },
  });

  const post = await request.post(`/api/t/juniper-row/availability?${q}`);
  expect(post.status()).toBe(405);
});
