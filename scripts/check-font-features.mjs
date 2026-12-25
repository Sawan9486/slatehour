#!/usr/bin/env node
// Lists the family name and OpenType GSUB features of each WOFF2 font that next/font downloaded,
// to confirm Public Sans has `tnum` (tabular figures). Usage, after a build or dev run:
//   node scripts/check-font-features.mjs [dir]   (default: .next/static/media)
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { brotliDecompressSync } from "node:zlib";

const KNOWN = [
  "cmap",
  "head",
  "hhea",
  "hmtx",
  "maxp",
  "name",
  "OS/2",
  "post",
  "cvt ",
  "fpgm",
  "glyf",
  "loca",
  "prep",
  "CFF ",
  "VORG",
  "EBDT",
  "EBLC",
  "gasp",
  "hdmx",
  "kern",
  "LTSH",
  "PCLT",
  "VDMX",
  "vhea",
  "vmtx",
  "BASE",
  "GDEF",
  "GPOS",
  "GSUB",
  "EBSC",
  "JSTF",
  "MATH",
  "CBDT",
  "CBLC",
  "COLR",
  "CPAL",
  "SVG ",
  "sbix",
  "acnt",
  "avar",
  "bdat",
  "bloc",
  "bsln",
  "cvar",
  "fdsc",
  "feat",
  "fmtx",
  "fvar",
  "gvar",
  "hsty",
  "just",
  "lcar",
  "mort",
  "morx",
  "opbd",
  "prop",
  "trak",
  "Zapf",
  "Silf",
  "Glat",
  "Gloc",
  "Feat",
  "Sill",
];

function base128(buf, pos) {
  let value = 0;
  for (let i = 0; i < 5; i++) {
    const b = buf[pos.at++];
    value = (value << 7) | (b & 0x7f);
    if ((b & 0x80) === 0) return value >>> 0;
  }
  throw new Error("bad UIntBase128");
}

function tablesOf(woff2) {
  if (woff2.toString("latin1", 0, 4) !== "wOF2") throw new Error("not WOFF2");
  const numTables = woff2.readUInt16BE(12);
  const compressedLength = woff2.readUInt32BE(20);
  const pos = { at: 48 };
  const dir = [];
  for (let i = 0; i < numTables; i++) {
    const flags = woff2[pos.at++];
    const tag =
      (flags & 0x3f) === 63 ? woff2.toString("latin1", pos.at, (pos.at += 4)) : KNOWN[flags & 0x3f];
    const version = flags >> 6;
    const origLength = base128(woff2, pos);
    const transformed = tag === "glyf" || tag === "loca" ? version === 0 : version !== 0;
    const length = transformed ? base128(woff2, pos) : origLength;
    dir.push({ tag, length });
  }
  const data = brotliDecompressSync(woff2.subarray(pos.at, pos.at + compressedLength));
  const out = {};
  let offset = 0;
  for (const t of dir) {
    out[t.tag] = data.subarray(offset, offset + t.length);
    offset += t.length;
  }
  return out;
}

function familyName(name) {
  const count = name.readUInt16BE(2);
  const strings = name.readUInt16BE(4);
  for (let i = 0; i < count; i++) {
    const r = 6 + i * 12;
    const [platform, , , id, length, off] = [0, 2, 4, 6, 8, 10].map((o) =>
      name.readUInt16BE(r + o),
    );
    if (id === 1 && platform === 3) {
      const raw = name.subarray(strings + off, strings + off + length);
      return Buffer.from(raw).swap16().toString("utf16le");
    }
  }
  return "?";
}

function gsubFeatures(gsub) {
  if (!gsub) return [];
  const list = gsub.readUInt16BE(6);
  const count = gsub.readUInt16BE(list);
  const tags = new Set();
  for (let i = 0; i < count; i++)
    tags.add(gsub.toString("latin1", list + 2 + i * 6, list + 6 + i * 6));
  return [...tags].sort();
}

const dir = path.resolve(process.argv[2] ?? ".next/static/media");
for (const file of (await readdir(dir)).filter((f) => f.endsWith(".woff2")).sort()) {
  const tables = tablesOf(await readFile(path.join(dir, file)));
  const features = gsubFeatures(tables.GSUB);
  console.log(
    `${familyName(tables.name).padEnd(16)} tnum=${features.includes("tnum") ? "yes" : "NO "}  ${file}  GSUB: ${features.join(" ")}`,
  );
}
