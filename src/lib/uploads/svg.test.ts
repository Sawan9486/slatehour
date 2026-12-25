// The SVG allow-list (PRD F17.1). The attacks that matter here and the usual ways round
// a filter; every accepted result is also checked against what may be in it at all.
import { sanitizeSvg } from "./svg";

const wrap = (inner: string, attrs = 'viewBox="0 0 32 32"') =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${attrs}>${inner}</svg>`;
const DOT = '<circle cx="16" cy="16" r="8" fill="teal"/>';

/** Nothing that could run or fetch, whatever went in. */
function expectInert(svg: string) {
  const rest = svg.replace('xmlns="http://www.w3.org/2000/svg"', "");
  expect(rest).not.toMatch(/script|foreignobject|iframe|<image|<use|<style|<animate|<set|<a[\s>]/i);
  expect(rest).not.toMatch(
    /\son\w+\s*=|href|javascript|data:|https?:|\/\/|@import|<!|<\?|&(?!amp;|lt;|gt;|quot;)/i,
  );
  for (const m of rest.matchAll(/url\(([^)]*)\)/g)) expect(m[1]).toMatch(/^#[\w.-]+$/);
  const parsed = new DOMParser().parseFromString(svg, "image/svg+xml");
  expect(parsed.querySelector("parsererror")).toBeNull();
}

const RED = `#${"c0212f"}`;

describe("what comes out", () => {
  it("keeps a plain logo: groups, shapes, gradients, clip paths, a title", () => {
    const r = sanitizeSvg(
      `<?xml version="1.0" encoding="utf-8"?><!-- made by hand -->\n` +
        wrap(
          `<title>Stones &amp; more</title><defs><linearGradient id="g1"><stop offset="0%" stop-color="white"/></linearGradient>` +
            `<clipPath id="c"><rect width="10" height="10"/></clipPath></defs>` +
            `<g transform="translate(1 2) rotate(-4)" clip-path="url(#c)"><path d="M1 1L3-4.5e1Z" fill="url(#g1)"/>${DOT}</g>`,
        ),
    );
    expect(r).toMatchObject({ ok: true, dropped: false });
    if (!r.ok) return;
    expectInert(r.svg);
    expect(r.svg).toContain("<title>Stones &amp; more</title>");
    expect(r.svg).toContain('fill="url(#g1)"');
    expect(r.svg).toContain('transform="translate(1 2) rotate(-4)"');
    expect(sanitizeSvg(r.svg)).toEqual({ ...r }); // Cleaning twice changes nothing.
  });

  it("reads a style attribute's paint, and drops drawing programs' own data quietly", () => {
    const r = sanitizeSvg(
      wrap(
        '<metadata><rdf:RDF about="http://x.example"/></metadata><sodipodi:namedview id="v"/>' +
          `<path d="M0 0h9" style="fill:${RED}; stroke : none;-inkscape-x:1" inkscape:label="a"/>`,
      ),
    );
    expect(r).toMatchObject({ ok: true, dropped: false });
    expect(r.ok && r.svg).toContain(`<path d="M0 0h9" fill="${RED}" stroke="none"/>`);
  });

  it("gives a viewBox to a file that only has a size", () => {
    const r = sanitizeSvg(wrap(DOT, 'width="40px" height="20"'));
    expect(r.ok && r.svg).toContain('viewBox="0 0 40 20" width="40" height="20"');
    expect(sanitizeSvg(wrap(DOT, "")).ok).toBe(false);
  });
});

describe("what can't get through", () => {
  it.each([
    ["script", `<script>alert(1)</script>${DOT}`],
    ["script with a source", `<script xlink:href="https://evil.example/x.js"/>${DOT}`],
    ["script in CDATA", `<script><![CDATA[alert(1)]]></script>${DOT}`],
    ["an event handler", `<g onclick="alert(1)">${DOT}</g>`],
    ["an event handler in capitals", `<circle cx="1" cy="1" r="1" ONLOAD="alert(1)"/>`],
    ["foreignObject", `<foreignObject><body><img src="x"/></body></foreignObject>${DOT}`],
    ["a nested svg with a handler", `<svg onload="alert(1)">${DOT}</svg>${DOT}`],
    ["an external image", `<image href="https://evil.example/pixel.png"/>${DOT}`],
    ["a data: image", `<image xlink:href="data:image/svg+xml;base64,PHN2Zz4="/>${DOT}`],
    ["an external use", `<use href="https://evil.example/a.svg#x"/>${DOT}`],
    ["a data: use", `<use xlink:href="data:image/svg+xml,&lt;svg/&gt;#x"/>${DOT}`],
    ["a javascript: link", `<a href="javascript:alert(1)">${DOT}</a>${DOT}`],
    ["an entity-coded javascript: link", `<a href="java&#115;cript:alert(1)">x</a>${DOT}`],
    ["an external fill", `<path d="M0 0" fill="url(https://evil.example/#a)"/>`],
    ["an external fill, entity-coded", `<path d="M0 0" fill="url(&#104;ttps://evil.example)"/>`],
    ["a data: fill", `<path d="M0 0" fill="url(data:image/svg+xml,x)"/>`],
    ["a style with a URL", `<path d="M0 0" style="fill:url('//evil.example/a')"/>`],
    ["a style element", `<style>@import url(https://evil.example/a.css);</style>${DOT}`],
    ["animation of a link", `<animate attributeName="href" values="javascript:alert(1)"/>${DOT}`],
    ["set", `<set attributeName="onmouseover" to="alert(1)"/>${DOT}`],
    ["a prefixed script", `<svg:script>alert(1)</svg:script>${DOT}`],
    ["a filter", `<g filter="url(#f)">${DOT}</g>`],
    ["markup in a title", `<title>&lt;script&gt;alert(1)&lt;/script&gt;</title>${DOT}`],
    ["a quote breaking out", `<path d="M0 0" fill="red&quot; onload=&quot;alert(1)"/>`],
  ])("%s is left out", (_name, inner) => {
    const r = sanitizeSvg(wrap(inner));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    if (inner.includes("&lt;script")) {
      // Only ever text: escaped, and one title element.
      expect(r.svg).toContain("<title>&lt;script&gt;alert(1)&lt;/script&gt;</title>");
    } else {
      expectInert(r.svg);
      expect(r.svg).not.toMatch(/alert|evil/);
      if (!inner.includes('d="M0 0"') || !/fill="(red|url)/.test(inner)) return;
      expect(r.svg).toContain('<path d="M0 0"/>');
    }
  });

  it("says when something visible was left out", () => {
    expect(sanitizeSvg(wrap(`<text>Hi</text>${DOT}`))).toMatchObject({ ok: true, dropped: true });
    expect(sanitizeSvg(wrap(`<g class="a">${DOT}</g>`))).toMatchObject({ dropped: true });
  });

  it.each([
    ["an entity definition", `<!DOCTYPE svg [<!ENTITY x "y">]>${wrap(DOT)}`],
    ["a billion laughs", `<!DOCTYPE svg [<!ENTITY a "aa"><!ENTITY b "&a;&a;">]>${wrap("&b;")}`],
    [
      "an external entity",
      `<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]>${wrap("&x;")}`,
    ],
    ["an unknown entity", wrap(`<title>&nbsp;</title>${DOT}`)],
    [
      "a stylesheet instruction",
      `<?xml-stylesheet href="https://evil.example/a.css"?>${wrap(DOT)}`,
    ],
    ["HTML", `<html><body>${wrap(DOT)}</body></html>`],
    ["tags that don't match", wrap(`<g>${DOT}</path>`)],
    ["an unclosed file", wrap(DOT).replace("</svg>", "")],
    ["something after the end", `${wrap(DOT)}<script>alert(1)</script>`],
    ["an unquoted attribute", wrap("<path d=M0 onload=alert(1)>")],
    ["an attribute twice", wrap('<path d="M0 0" d="M1 1"/>')],
    ["a tag in an attribute", wrap('<path d="<script>"/>')],
    ["a slash trick", wrap("<path/onload=alert(1)>")],
    ["nothing drawn", wrap("<title>Empty</title>")],
    ["only text", wrap("<text>Logo</text>")],
    ["no markup at all", "hello"],
    ["deep nesting", wrap("<g>".repeat(60) + DOT + "</g>".repeat(60))],
    ["too many shapes", wrap(DOT.repeat(5001))],
    ["a NUL byte", wrap(DOT).replace("circle", "cir\0cle")],
  ])("%s is refused", (_name, source) => {
    const r = sanitizeSvg(source);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/^[A-Z].*\.$/);
  });

  it("isn't slowed down by input made to stall a pattern", () => {
    const started = performance.now();
    for (const bad of [
      `<g transform="${"scale(1)   ".repeat(5000)}x">${DOT}</g>`,
      `<path d="M0 0" fill="${"a".repeat(50_000)}!"/>${DOT}`,
      `<path ${" ".repeat(100_000)}/ >`,
      `<g ${"a=' ' ".repeat(20_000)}`,
    ]) {
      sanitizeSvg(wrap(bad));
    }
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it("takes a doctype without definitions, as Illustrator writes it", () => {
    const doctype =
      '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">';
    const r = sanitizeSvg(`<?xml version="1.0"?>${doctype}${wrap(DOT)}`);
    expect(r.ok && r.svg).not.toContain("DOCTYPE");
  });
});
