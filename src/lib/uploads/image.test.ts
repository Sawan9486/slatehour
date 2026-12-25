// @vitest-environment node
// Uploads judged by their bytes: kinds, sizes, names that lie, and what is left behind.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { readImage } from "./image";
import { folderStorage, uploadStorage } from "./storage";

const text = (s: string) => new TextEncoder().encode(s);
const chunk = (name: string, data: Uint8Array) => {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(name, 4, "latin1");
  out.set(data, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
};
function png(width = 2, height = 2, extra: Buffer[] = [], tail = Buffer.alloc(0)): Uint8Array {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const rows = deflateSync(Buffer.alloc(14));
  const start = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return new Uint8Array(
    Buffer.concat([
      start,
      chunk("IHDR", head),
      ...extra,
      chunk("IDAT", rows),
      chunk("IEND", Buffer.alloc(0)),
      tail,
    ]),
  );
}
const segment = (marker: number, data: number[]) => [
  ...[0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 255],
  ...data,
];
const bytesOf = (s: string) => [...s].map((c) => c.charCodeAt(0));
/** EXIF, little-endian: an orientation, then a note a camera might leave. */
const exif = (orientation: number) =>
  segment(0xe1, [
    ...bytesOf("Exif\0\0"),
    ...[0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0],
    ...[0x12, 0x01, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0, 0, 0, 0, 0],
    ...bytesOf("GPS 30.2672N"),
  ]);
function jpeg(o: { width?: number; extra?: number[]; tail?: number[] } = {}): Uint8Array {
  const w = o.width ?? 40;
  return Uint8Array.from([
    ...[0xff, 0xd8],
    ...segment(0xe0, bytesOf("JFIF\0")),
    ...(o.extra ?? []),
    ...segment(0xc0, [8, 0, 30, w >> 8, w & 255, 1, 1, 0x11, 0]),
    ...segment(0xda, [1, 1, 0, 0, 63, 0]),
    ...[1, 2, 0xff, 0, 3, 0xff, 0xd0, 4], // Stuffing and a restart marker inside the data.
    ...[0xff, 0xd9],
    ...(o.tail ?? []),
  ]);
}
const latin = (b: Uint8Array) => Buffer.from(b).toString("latin1");
const SVG = text(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M0 0h9"/></svg>',
);

describe("readImage", () => {
  it("takes an SVG or PNG logo, and a JPEG or PNG cover", () => {
    expect(readImage("logo", "logo.svg", SVG)).toMatchObject({ ok: true, type: "svg" });
    expect(readImage("logo", "Logo.PNG", png())).toMatchObject({ ok: true, type: "png" });
    expect(readImage("cover", "front.jpeg", jpeg())).toMatchObject({ ok: true, type: "jpg" });
    expect(readImage("cover", "front.png", png())).toMatchObject({ ok: true, type: "png" });
    expect(readImage("cover", "front.svg", SVG).ok).toBe(false);
    expect(readImage("logo", "logo.jpg", jpeg()).ok).toBe(false);
  });

  it.each([
    ["an SVG named .png", "logo.png", SVG],
    ["HTML named .png", "logo.png", text("<html><script>alert(1)</script></html>")],
    ["a PNG named .svg", "logo.svg", png()],
    ["a script named .png", "logo.png", text("alert(1)")],
    ["a GIF", "logo.gif", text("GIF89a")],
    ["no ending", "logo", png()],
    ["a UTF-16 SVG", "logo.svg", new Uint8Array(Buffer.from("﻿<svg/>", "utf16le"))],
    ["an empty file", "logo.svg", new Uint8Array()],
  ])("refuses %s", (_name, file, bytes) => {
    expect(readImage("logo", file, bytes).ok).toBe(false);
  });

  it("caps the file size at 200 KB and 400 KB", () => {
    const big = (kb: number) => {
      const b = new Uint8Array(kb * 1024 + 1);
      b.set(png());
      return b;
    };
    expect(readImage("logo", "a.png", big(200))).toMatchObject({ message: /200 KB/ });
    expect(readImage("cover", "a.png", big(400))).toMatchObject({ message: /400 KB/ });
  });

  it("refuses a picture that claims to be enormous, or is cut short or altered", () => {
    expect(readImage("logo", "a.png", png(60_000, 60_000))).toMatchObject({ message: /too large/ });
    expect(readImage("cover", "a.jpg", jpeg({ width: 60_000 }))).toMatchObject({
      message: /too large/,
    });
    expect(readImage("logo", "a.png", png().subarray(0, 50)).ok).toBe(false);
    const altered = png();
    altered[20] = 9;
    expect(readImage("logo", "a.png", altered).ok).toBe(false);
    expect(readImage("cover", "a.jpg", jpeg().subarray(0, 30)).ok).toBe(false);
  });

  it("leaves a photo's notes, place and anything after the picture behind", () => {
    const p = readImage(
      "logo",
      "a.png",
      png(2, 2, [chunk("tEXt", Buffer.from("Author\0Lena"))], Buffer.from("<script>")),
    );
    expect(p.ok && latin(p.bytes)).toBe(latin(png()));

    const extra = [...exif(1), ...segment(0xfe, bytesOf("by Lena"))];
    const j = readImage("cover", "a.jpg", jpeg({ extra, tail: bytesOf("<script>") }));
    expect(j.ok && latin(j.bytes)).toBe(latin(jpeg()));
  });

  it("keeps a photo the right way up", () => {
    const j = readImage("cover", "a.jpg", jpeg({ extra: exif(6) }));
    if (!j.ok) throw new Error(j.message);
    expect(latin(j.bytes)).not.toContain("GPS");
    // Read back by the same reader: the orientation is there, and nothing else changes.
    expect(readImage("cover", "a.jpg", j.bytes)).toMatchObject({ ok: true, bytes: j.bytes });
    expect(j.bytes.length).toBe(jpeg().length + 36);
  });
});

describe("folderStorage, the local test double", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "slatehour-uploads-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const tenant = "11111111-1111-4111-8111-111111111111";
  const key = `${tenant}/logo-22222222-2222-4222-8222-222222222222.png`;

  it("puts, gets, lists one tenant's and removes", async () => {
    const s = folderStorage(dir);
    expect(await s.get(key)).toBeNull();
    expect(await s.list(tenant)).toEqual([]);
    await s.put(key, png());
    expect(latin((await s.get(key))!)).toBe(latin(png()));
    expect(await s.list(tenant)).toEqual([key]);
    expect(await s.list(tenant.replaceAll("1", "3"))).toEqual([]);
    await s.remove([key, key]);
    expect(await s.get(key)).toBeNull();
  });

  it.each(["../../etc/passwd", `${tenant}/../x.png`, `${tenant}/logo.html`, "", "/etc/passwd"])(
    "refuses the key %s",
    async (bad) => {
      const s = folderStorage(dir);
      await expect(s.get(bad)).rejects.toThrow("Not an upload key.");
      await expect(s.put(bad, png())).rejects.toThrow();
      await expect(s.remove([bad])).rejects.toThrow();
    },
  );

  it("is off unless a folder is set; a Blob token alone doesn't switch uploads on", () => {
    expect(uploadStorage({})).toBeNull();
    expect(uploadStorage({ BLOB_READ_WRITE_TOKEN: "x" } as never)).toBeNull();
  });
});
