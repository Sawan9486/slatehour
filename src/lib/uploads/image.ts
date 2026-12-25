// What an uploaded logo or cover really is, from its bytes (PRD F17.1): the name and the type the
// browser gives are only compared, never trusted. PNG and JPEG are walked piece by piece and
// written out again with the picture data only, so a photo's location and camera details, notes
// and anything stuck on the end don't reach a public page. SVG goes through svg.ts.

import { crc32 } from "node:zlib";
import { sanitizeSvg } from "./svg";

export type ImageKind = "logo" | "cover";
export type ImageType = "svg" | "png" | "jpg";

export const IMAGE_RULES: Record<
  ImageKind,
  { types: ImageType[]; maxBytes: number; label: string }
> = {
  logo: { types: ["svg", "png"], maxBytes: 200 * 1024, label: "SVG or PNG, up to 200 KB" },
  cover: { types: ["jpg", "png"], maxBytes: 400 * 1024, label: "JPEG or PNG, up to 400 KB" },
};
export const CONTENT_TYPES: Record<ImageType, string> = {
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
};
/** Pixels on a side. A small file can claim to be enormous and stall the browser that opens it. */
const MAX_SIDE = 6000;

export type ImageResult =
  | { ok: true; type: ImageType; bytes: Uint8Array<ArrayBuffer>; dropped: boolean }
  | { ok: false; message: string };

const no = (message: string): ImageResult => ({ ok: false, message });
const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const NAMES: Record<ImageType, string> = { svg: "an SVG", png: "a PNG", jpg: "a JPEG" };
const BROKEN = "That picture is damaged or incomplete. Export it again.";
const TOO_WIDE = `That picture is too large: ${MAX_SIDE} pixels is the most on a side.`;

function typeOf(b: Uint8Array): ImageType | null {
  if (PNG_START.every((v, i) => b[i] === v)) return "png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  const start = new TextDecoder().decode(b.subarray(0, 1024)).replace(/^﻿/, "").trimStart();
  return start.startsWith("<") ? "svg" : null;
}

export function readImage(kind: ImageKind, fileName: string, input: Uint8Array): ImageResult {
  const rule = IMAGE_RULES[kind];
  if (input.length === 0) return no("That file is empty.");
  if (input.length > rule.maxBytes) {
    return no(`That file is too big: ${Math.round(rule.maxBytes / 1024)} KB is the most.`);
  }
  const type = typeOf(input);
  if (!type || !rule.types.includes(type)) return no(`Choose a file of this kind: ${rule.label}.`);
  const ending = /\.([a-z0-9]+)$/i.exec(fileName)?.[1]?.toLowerCase();
  if ((ending === "jpeg" ? "jpg" : ending) !== type) {
    return no(
      `That file is ${NAMES[type]}, but its name says something else. Rename or export it.`,
    );
  }
  if (type === "png") return readPng(input);
  if (type === "jpg") return readJpeg(input);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(input);
  } catch {
    return no("That SVG isn't saved as UTF-8 text. Export it again, or use a PNG.");
  }
  const clean = sanitizeSvg(text);
  if (!clean.ok) return clean;
  return { ok: true, type, bytes: new TextEncoder().encode(clean.svg), dropped: clean.dropped };
}

function join(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** The chunks that draw the picture. Text, time, EXIF and unknown ones are left behind. */
const PNG_KEEP = new Set("IHDR PLTE IDAT IEND tRNS gAMA cHRM sRGB iCCP sBIT pHYs bKGD".split(" "));

function readPng(b: Uint8Array): ImageResult {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const parts = [b.subarray(0, 8)];
  let at = 8;
  let data = false;
  for (let first = true; ; first = false) {
    if (at + 12 > b.length) return no(BROKEN);
    const length = view.getUint32(at);
    const end = at + 12 + length;
    if (end > b.length) return no(BROKEN);
    const name = String.fromCharCode(...b.subarray(at + 4, at + 8));
    if (first !== (name === "IHDR") || (first && length !== 13)) return no(BROKEN);
    if (crc32(b.subarray(at + 4, end - 4)) !== view.getUint32(end - 4)) return no(BROKEN);
    if (first) {
      const [w, h] = [view.getUint32(at + 8), view.getUint32(at + 12)];
      if (w === 0 || h === 0) return no(BROKEN);
      if (w > MAX_SIDE || h > MAX_SIDE) return no(TOO_WIDE);
    }
    if (name === "IDAT") data = true;
    if (PNG_KEEP.has(name)) parts.push(b.subarray(at, end));
    at = end;
    if (name === "IEND") break;
  }
  return data ? { ok: true, type: "png", bytes: join(parts), dropped: false } : no(BROKEN);
}

/** The EXIF orientation (1 to 8), the one detail a photo needs to stand the right way up. */
function orientationOf(segment: Uint8Array): number {
  if (String.fromCharCode(...segment.subarray(4, 10)) !== "Exif\0\0") return 1;
  const t = segment.subarray(10);
  if (t.length < 14) return 1;
  const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const little = t[0] === 0x49;
  const ifd = v.getUint32(4, little);
  if (ifd + 2 > t.length) return 1;
  const count = v.getUint16(ifd, little);
  for (let i = 0, at = ifd + 2; i < count && at + 12 <= t.length; i += 1, at += 12) {
    if (v.getUint16(at, little) !== 0x0112) continue;
    const value = v.getUint16(at + 8, little);
    return value >= 1 && value <= 8 ? value : 1;
  }
  return 1;
}

/** An EXIF segment holding the orientation and nothing else. */
const orientationSegment = (value: number) =>
  Uint8Array.from([
    ...[0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0],
    ...[0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1],
    ...[0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, value, 0, 0],
    ...[0, 0, 0, 0],
  ]);

function readJpeg(b: Uint8Array): ImageResult {
  const parts: Uint8Array[] = [];
  let at = 2;
  let frame = false;
  let scan = false;
  let orientation = 1;
  for (;;) {
    if (b[at] !== 0xff || at + 2 > b.length) return no(BROKEN);
    const marker = b[at + 1]!;
    if (marker === 0xff) {
      at += 1; // Fill byte.
      continue;
    }
    if (marker === 0xd9) break;
    if (at + 4 > b.length) return no(BROKEN);
    const length = b[at + 2]! * 256 + b[at + 3]!;
    let end = at + 2 + length;
    if (length < 2 || end > b.length) return no(BROKEN);
    const segment = b.subarray(at, end);
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) {
      if (length < 8) return no(BROKEN);
      const h = b[at + 5]! * 256 + b[at + 6]!;
      const w = b[at + 7]! * 256 + b[at + 8]!;
      if (w === 0 || h === 0) return no(BROKEN);
      if (w > MAX_SIDE || h > MAX_SIDE) return no(TOO_WIDE);
      frame = true;
    }
    if (marker === 0xda) {
      // Compressed data follows, up to the next marker that isn't stuffing or a restart.
      scan = true;
      while (end < b.length) {
        const next = b[end + 1];
        if (b[end] === 0xff && next !== 0 && !(next! >= 0xd0 && next! <= 0xd7)) break;
        end += 1;
      }
    }
    if (marker === 0xe1) orientation = Math.max(orientation, orientationOf(segment));
    // Application data and comments go, but for JFIF, a color profile and Adobe's color note.
    const icc =
      marker === 0xe2 && String.fromCharCode(...segment.subarray(4, 15)) === "ICC_PROFILE";
    const extra = (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;
    if (!extra || marker === 0xe0 || marker === 0xee || icc) parts.push(b.subarray(at, end));
    at = end;
  }
  if (!frame || !scan) return no(BROKEN);
  const start = [Uint8Array.of(0xff, 0xd8)];
  if (orientation > 1) start.push(orientationSegment(orientation));
  return {
    ok: true,
    type: "jpg",
    bytes: join([...start, ...parts, Uint8Array.of(0xff, 0xd9)]),
    dropped: false,
  };
}
