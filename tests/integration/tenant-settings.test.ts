// PRD F17: against real Postgres as the app role, with a folder for the upload
// store: one business's settings and pictures never reach another's, a replaced picture is
// deleted, and only the pictures a business uses now are served.
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import type { Database } from "@/lib/db/client";
import { tenants } from "@/lib/db/schema";
import { loadSettings, saveSettings, type SettingsInput } from "@/lib/dashboard/settings";
import { folderStorage } from "@/lib/uploads/storage";
import {
  imageHeaders,
  keyOf,
  openImage,
  removeImage,
  saveImage,
  type ImageDeps,
} from "@/lib/uploads/tenant-images";
import { adminDb, appDb, createMiniTenant, type MiniTenant } from "./helpers";

let admin: Database;
let app: Database;
let a: MiniTenant;
let b: MiniTenant;
let deps: ImageDeps;
const dir = mkdtempSync(path.join(tmpdir(), "slatehour-int-uploads-"));

beforeAll(async () => {
  admin = adminDb();
  app = appDb(3);
  a = await createMiniTenant(admin, `set-a-${randomUUID().slice(0, 8)}`);
  b = await createMiniTenant(admin, `set-b-${randomUUID().slice(0, 8)}`);
  deps = { storage: folderStorage(dir), withTenant: app.withTenant };
});
afterAll(async () => {
  for (const t of [a, b]) {
    await admin.withTenant(t.id, (tx) => tx.delete(tenants).where(eq(tenants.id, t.id)));
  }
  await app.end();
  await admin.end();
  rmSync(dir, { recursive: true, force: true });
});

const rowOf = async (t: MiniTenant) =>
  (await admin.withTenant(t.id, (tx) => tx.select().from(tenants).where(eq(tenants.id, t.id))))[0]!;
const svg = (d: string) => ({
  name: "logo.svg",
  bytes: new TextEncoder().encode(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9" onload="alert(1)"><path d="${d}"/></svg>`,
  ),
});
const files = (t: MiniTenant) => {
  try {
    return readdirSync(path.join(dir, t.id));
  } catch {
    return [];
  }
};
const value: SettingsInput = {
  phone: "+15125550147",
  address: { line1: "9 New Street", city: "Austin", region: "TX", postal: "78702", country: "US" },
  intro: "New words.",
  accentHex: "#24507a",
  cancellationWindowHours: 12,
  minNoticeMinutes: 60,
  horizonDays: 30,
};

describe("settings", () => {
  it("saves this business only; another's ID in the call changes nothing", async () => {
    const before = await rowOf(b);
    expect(await app.withTenant(a.id, (tx) => saveSettings(tx, a.id, value, new Date()))).toBe(
      true,
    );
    expect(await app.withTenant(a.id, (tx) => loadSettings(tx, a.id))).toMatchObject(value);
    // Inside A's transaction, B's row can't be seen or written.
    expect(await app.withTenant(a.id, (tx) => saveSettings(tx, b.id, value, new Date()))).toBe(
      false,
    );
    expect(await app.withTenant(a.id, (tx) => loadSettings(tx, b.id))).toBeNull();
    expect(await rowOf(b)).toEqual(before);
  });
});

describe("pictures", () => {
  it("stores a cleaned logo, serves it, and deletes the one it replaces", async () => {
    expect(await saveImage(deps, a, "logo", svg("M0 0h1"))).toEqual({ ok: true, dropped: false });
    const first = (await rowOf(a)).logoUrl!;
    expect(first).toMatch(new RegExp(`^/b/${a.slug}/media/logo-[0-9a-f-]{36}\\.svg$`));
    const open = async (t: MiniTenant, file: string) =>
      openImage(deps.storage, { ...t, ...(await rowOf(t)) }, file);
    const file = first.split("/").at(-1)!;
    const image = (await open(a, file))!;
    expect(new TextDecoder().decode(image.bytes)).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9" width="9" height="9"><path d="M0 0h1"/></svg>',
    );
    // The same file name under the other business's address is nothing.
    expect(await open(b, file)).toBeNull();

    await saveImage(deps, a, "logo", svg("M0 0h2"));
    expect((await rowOf(a)).logoUrl).not.toBe(first);
    expect(files(a)).toHaveLength(1);
    expect(await open(a, file)).toBeNull();

    await removeImage(deps, a, "logo");
    expect((await rowOf(a)).logoUrl).toBeNull();
    expect(files(a)).toEqual([]);
  });

  it("keeps nothing of a refused file, or when the row can't be written", async () => {
    expect(await saveImage(deps, b, "logo", { ...svg("M0 0"), name: "logo.png" })).toMatchObject({
      ok: false,
    });
    const down: ImageDeps = { ...deps, withTenant: () => Promise.reject(new Error("down")) };
    await expect(saveImage(down, b, "logo", svg("M0 0"))).rejects.toThrow("down");
    expect(files(b)).toEqual([]);
    expect((await rowOf(b)).logoUrl).toBeNull();
  });

  it("never deletes or serves anything but its own uploads", async () => {
    const foreign = `/b/${b.slug}/media/logo-${randomUUID()}.svg`;
    for (const url of [foreign, "/images/cover.jpg", "https://x.example/a.png", null]) {
      expect(keyOf(a, url)).toBeNull();
    }
    expect(keyOf(a, `/b/${a.slug}/media/../${b.id}/logo-${randomUUID()}.svg`)).toBeNull();
    const row = { ...a, logoUrl: "/images/seeded.svg", coverUrl: null };
    expect(await openImage(deps.storage, row, "seeded.svg")).toBeNull();
    expect(await openImage(null, row, "seeded.svg")).toBeNull();
  });

  it("serves pictures as pictures: exact type, no sniffing, nothing may run", () => {
    expect(imageHeaders("svg")).toMatchObject({
      "content-type": "image/svg+xml",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    });
    expect(imageHeaders("jpg")["content-type"]).toBe("image/jpeg");
  });
});
