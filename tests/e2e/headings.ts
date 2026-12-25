import type { Page } from "@playwright/test";

/** Every visible h1–h3 whose last line is one lone word (the heading rule), as "text | word". */
export async function loneLastWords(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    for (const h of document.querySelectorAll<HTMLElement>("h1, h2, h3")) {
      if (h.offsetParent === null || h.classList.contains("sr-only")) continue;
      const words: { text: string; top: number }[] = [];
      const walker = document.createTreeWalker(h, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const m of (node.textContent ?? "").matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(node, m.index);
          range.setEnd(node, m.index + m[0].length);
          const box = range.getBoundingClientRect();
          words.push({ text: m[0], top: Math.round(box.bottom) });
        }
      }
      if (words.length < 2) continue;
      const last = words.at(-1)!;
      const onLast = words.filter((w) => Math.abs(w.top - last.top) < 4).length;
      const lines = new Set(words.map((w) => w.top)).size;
      if (lines > 1 && onLast === 1) out.push(`${h.textContent} | ${last.text}`);
    }
    return out;
  });
}

export const HEADING_WIDTHS = [320, 390, 768, 1280, 1440];
