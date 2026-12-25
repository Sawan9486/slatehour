// Uploaded SVG logos (PRD F17.1). An SVG is a document that can hold scripts, so nothing of the
// upload is passed on: it is read with a small strict parser, and a new file is written from the
// shapes and attributes on the lists below. Anything else (script, foreignObject, style, image,
// use, links, event handlers, any URL) has no way into the output, known to us or not. A file
// that isn't well formed, or defines entities, is refused rather than guessed at.
//
// The result is still served only as an image, from its own route, under a policy that runs
// nothing (app/b/[slug]/media). It is never put into a page as markup.

const DRAWN = new Set(["path", "circle", "ellipse", "rect", "line", "polyline", "polygon"]);
const ELEMENTS = new Set([
  ...DRAWN,
  "svg",
  "g",
  "defs",
  "linearGradient",
  "radialGradient",
  "stop",
  "clipPath",
  "title",
  "desc",
]);
/** Files from drawing programs are full of these; dropping them changes nothing you can see. */
const INVISIBLE = /^(metadata|sodipodi:.+|inkscape:.+|rdf:.+|i:.+|x:.+)$/;

const NUM = "[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][-+]?\\d+)?";
const LENGTH = new RegExp(`^${NUM}(?:px|%)?$`);
const NUMBERS = /^[-+0-9.eE,\s]*$/;
const PATH = /^[MmZzLlHhVvCcSsQqTtAa0-9eE+\-.,\s]*$/;
// One place only for the space between two functions, so a long run of it can't be split many ways.
const TRANSFORM =
  /^\s*(?:(?:matrix|translate|scale|rotate|skewX|skewY)\s*\([-+0-9.eE,\s]*\)[\s,]*)*$/;
const ID = /^[A-Za-z_][\w.-]{0,63}$/;
const LOCAL = /^url\(\s*["']?#[A-Za-z_][\w.-]{0,63}["']?\s*\)$/;
const COLOR =
  /^(?:none|currentColor|[a-zA-Z]{3,20}|#[0-9a-fA-F]{3,8}|(?:rgb|rgba|hsl|hsla)\([-+0-9.,%\s/]*\))$/;
const WORD = /^[a-zA-Z-]{1,20}$/;

const isPaint = (v: string) => COLOR.test(v) || LOCAL.test(v);
const ATTRIBUTES: Record<string, (v: string) => boolean> = {
  id: (v) => ID.test(v),
  viewBox: (v) => viewBoxOf(v) !== null,
  d: (v) => PATH.test(v),
  points: (v) => NUMBERS.test(v),
  transform: (v) => TRANSFORM.test(v),
  gradientTransform: (v) => TRANSFORM.test(v),
  "stroke-dasharray": (v) => v === "none" || NUMBERS.test(v),
  "clip-path": (v) => v === "none" || LOCAL.test(v),
  preserveAspectRatio: (v) => /^[a-zA-Z ]{1,30}$/.test(v),
};
for (const name of [
  ..."x y x1 y1 x2 y2 cx cy fx fy r rx ry width height offset pathLength".split(" "),
  ..."opacity fill-opacity stroke-opacity stop-opacity".split(" "),
  ..."stroke-width stroke-miterlimit stroke-dashoffset".split(" "),
]) {
  ATTRIBUTES[name] = (v) => LENGTH.test(v);
}
for (const name of ["fill", "stroke", "stop-color", "color"]) ATTRIBUTES[name] = isPaint;
for (const name of [
  ..."fill-rule clip-rule stroke-linecap stroke-linejoin display visibility".split(" "),
  ..."gradientUnits clipPathUnits spreadMethod".split(" "),
]) {
  ATTRIBUTES[name] = (v) => WORD.test(v);
}

const MAX_ELEMENTS = 5000;
const MAX_DEPTH = 40;

export type SvgResult =
  | {
      ok: true;
      svg: string;
      /** Something visible may be missing from the result. */ dropped: boolean;
    }
  | { ok: false; message: string };

class Refused extends Error {}
const refuse = (message = "That SVG couldn't be read. Export it again, or use a PNG."): never => {
  throw new Refused(message);
};

function viewBoxOf(v: string): [number, number, number, number] | null {
  const n = v
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const [x, y, w, h] = n;
  const fine =
    n.length === 4 && n.every(Number.isFinite) && w! > 0 && h! > 0 && w! < 1e6 && h! < 1e6;
  return fine ? [x!, y!, w!, h!] : null;
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** Entities are decoded before a value is checked, so "java&#115;cript" gains nothing. */
function decode(text: string): string {
  return text.replace(/&([^;&\s]{0,12};?)?/g, (_all, ref: string | undefined) => {
    const name = ref?.endsWith(";") ? ref.slice(0, -1) : refuse();
    if (Object.hasOwn(NAMED, name)) return NAMED[name]!;
    const code = /^#x[0-9a-fA-F]{1,6}$/.test(name)
      ? parseInt(name.slice(2), 16)
      : /^#\d{1,7}$/.test(name)
        ? Number(name.slice(1))
        : refuse();
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : refuse();
  });
}

const escape = (text: string) =>
  text
    .replace(/[^\t\n\r -퟿-�\u{10000}-\u{10ffff}]/gu, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

/** The attributes on the list, with a style attribute's declarations read as attributes. */
function keptAttributes(raw: Map<string, string>): { kept: Map<string, string>; lost: boolean } {
  const kept = new Map<string, string>();
  let lost = false;
  const add = (name: string, value: string) => {
    const v = value.trim();
    if (Object.hasOwn(ATTRIBUTES, name) && ATTRIBUTES[name]!(v)) kept.set(name, v);
    else if (Object.hasOwn(ATTRIBUTES, name) || /^(filter|mask|class)$/.test(name)) lost = true;
  };
  for (const [name, value] of raw) if (name !== "style") add(name, value);
  for (const declaration of (raw.get("style") ?? "").split(";")) {
    const at = declaration.indexOf(":");
    if (at > 0) add(declaration.slice(0, at).trim().toLowerCase(), declaration.slice(at + 1));
  }
  return { kept, lost };
}

const TAG = /^<([A-Za-z_][\w.:-]*)((?:\s+[A-Za-z_][\w.:-]*\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/;
const ATTRIBUTE = /([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/g;

export function sanitizeSvg(source: string): SvgResult {
  try {
    return clean(source);
  } catch (error) {
    if (error instanceof Refused) return { ok: false, message: error.message };
    throw error;
  }
}

function clean(source: string): SvgResult {
  let rest = source.replace(/^﻿/, "").trim();
  if (rest.includes("\0")) refuse();
  rest = rest.replace(/^<\?xml\s[^?>]*\?>/, "");

  const out: string[] = [];
  /** Open elements; `keep` is false inside a dropped one. */
  const open: { name: string; keep: boolean }[] = [];
  let elements = 0;
  let drawn = 0;
  let dropped = false;
  let finished = false;

  while (rest !== "") {
    if (!rest.startsWith("<")) {
      const end = rest.indexOf("<");
      const text = end === -1 ? rest : rest.slice(0, end);
      rest = end === -1 ? "" : rest.slice(end);
      const top = open.at(-1);
      if (!top && text.trim() !== "") refuse();
      if (top?.keep && (top.name === "title" || top.name === "desc"))
        out.push(escape(decode(text)));
      continue;
    }
    const skip = (start: string, end: string) => {
      if (!rest.startsWith(start)) return false;
      const at = rest.indexOf(end, start.length);
      if (at === -1) refuse();
      rest = rest.slice(at + end.length);
      return true;
    };
    if (skip("<!--", "-->")) continue;
    if (open.length > 0 && skip("<![CDATA[", "]]>")) continue;
    if (/^<!DOCTYPE/i.test(rest) && open.length === 0 && !finished) {
      const doctype = /^<!DOCTYPE[^[\]<>]*>/i.exec(rest);
      // An internal subset is where entities are defined.
      rest = rest.slice(doctype ? doctype[0].length : refuse());
      continue;
    }
    const close = /^<\/([A-Za-z_][\w.:-]*)\s*>/.exec(rest);
    if (close) {
      const top = open.pop();
      if (top?.name !== close[1]) refuse();
      if (top!.keep) out.push(`</${top!.name}>`);
      rest = rest.slice(close[0].length);
      if (open.length === 0) finished = true;
      continue;
    }

    const tag = TAG.exec(rest) ?? refuse();
    rest = rest.slice(tag[0].length);
    const name = tag[1]!;
    const isRoot = open.length === 0;
    if (finished || (isRoot && name !== "svg")) refuse("That file isn't an SVG image.");
    elements += 1;
    if (elements > MAX_ELEMENTS || open.length >= MAX_DEPTH) {
      refuse("That SVG is too detailed for a logo. Simplify it, or use a PNG.");
    }
    const raw = new Map<string, string>();
    for (const [, key, double, single] of tag[2]!.matchAll(ATTRIBUTE)) {
      if (raw.has(key!)) refuse();
      raw.set(key!, decode(double ?? single ?? ""));
    }

    const inside = isRoot || open.at(-1)!.keep;
    const keep = inside && ELEMENTS.has(name) && (isRoot || name !== "svg");
    if (inside && !keep && !INVISIBLE.test(name)) dropped = true;
    if (keep) {
      const { kept, lost } = keptAttributes(raw);
      if (lost) dropped = true;
      if (isRoot) {
        const w = parseFloat(kept.get("width") ?? "");
        const h = parseFloat(kept.get("height") ?? "");
        const box = viewBoxOf(kept.get("viewBox") ?? `0 0 ${w} ${h}`);
        if (!box) refuse("That SVG doesn't say how big it is. Export it with a viewBox.");
        for (const k of ["x", "y", "width", "height", "id"]) kept.delete(k);
        kept.set("viewBox", box!.join(" "));
        // A size of its own, so an <img> knows its shape before it is laid out.
        kept.set("width", String(box![2]));
        kept.set("height", String(box![3]));
      }
      if (DRAWN.has(name)) drawn += 1;
      const attributes = [...kept].map(([k, v]) => ` ${k}="${escape(v)}"`).join("");
      out.push(`<${name}${isRoot ? ' xmlns="http://www.w3.org/2000/svg"' : ""}${attributes}`);
      out.push(tag[3] ? "/>" : ">");
    }
    if (!tag[3]) open.push({ name, keep });
    else if (isRoot) finished = true;
  }

  if (open.length > 0 || !finished) refuse();
  if (drawn === 0) {
    refuse("There are no shapes in that SVG we can use. Turn text into outlines, or use a PNG.");
  }
  return { ok: true, svg: out.join(""), dropped };
}
