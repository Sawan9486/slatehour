// Renders an EmailContent to HTML with React Email (@react-email/render) and to plain text.
// Plain .ts with createElement, not JSX: the seed script loads this through Node's type
// stripping, which doesn't compile JSX. Text from content is always a React child or attribute,
// so React escapes it; hrefs are our own absolute http(s) URLs (checked here).
//
// Email-safe markup: nested tables, inline styles, system fonts (Georgia for display, Arial for
// text: email clients don't load web fonts reliably), 600px wide. Colors come from tokens.css
// (palette.generated.ts) and the tenant's accent from its row.

import { createElement as h, type ReactNode } from "react";
import { render } from "@react-email/render";
import type { Block, EmailContent } from "./content";
import { EMAIL_PALETTE as P } from "./palette.generated";

const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "Arial, Helvetica, sans-serif";

export class UnsafeLinkError extends Error {}

function safeHref(href: string): string {
  const url = new URL(href);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new UnsafeLinkError("Email links must be http(s).");
  }
  return url.toString();
}

const text = (size: number, color: string = P.ink) => ({
  margin: "0 0 16px",
  fontFamily: SANS,
  fontSize: `${size}px`,
  lineHeight: `${Math.round(size * 1.55)}px`,
  color,
});

function blockHtml(block: Block, accent: string, key: number): ReactNode {
  switch (block.type) {
    case "text":
      return h("p", { key, style: text(16) }, block.text);
    case "muted":
      return h("p", { key, style: text(14, P["ink-muted"]) }, block.text);
    case "rule":
      return h("hr", {
        key,
        style: { border: "none", borderTop: `1px solid ${P.rule}`, margin: "24px 0" },
      });
    case "button":
      return h(
        "p",
        { key, style: { margin: "8px 0 24px" } },
        h(
          "a",
          {
            href: safeHref(block.href),
            style: {
              display: "inline-block",
              background: accent,
              color: P["on-dark"],
              fontFamily: SANS,
              fontSize: "16px",
              lineHeight: "24px",
              padding: "12px 20px",
              borderRadius: "4px",
              textDecoration: "none",
            },
          },
          block.text,
        ),
      );
    case "link":
      return h(
        "p",
        { key, style: text(16) },
        block.before ? `${block.before} ` : null,
        h(
          "a",
          { href: safeHref(block.href), style: { color: accent, textDecoration: "underline" } },
          block.text,
        ),
      );
    case "card":
      return h(
        "table",
        {
          key,
          role: "presentation",
          width: "100%",
          cellPadding: 0,
          cellSpacing: 0,
          style: {
            background: P["paper-raised"],
            border: `1px solid ${P.rule}`,
            borderLeft: `3px solid ${block.canceled ? P["ink-muted"] : accent}`,
            margin: "8px 0 24px",
          },
        },
        h(
          "tbody",
          null,
          h(
            "tr",
            null,
            h(
              "td",
              { style: { padding: "24px" } },
              h(
                "p",
                {
                  style: {
                    margin: "0 0 8px",
                    fontFamily: SANS,
                    fontSize: "13px",
                    letterSpacing: "0.04em",
                    fontVariantCaps: "all-small-caps",
                    color: P["ink-muted"],
                  },
                },
                block.canceled ? `${block.label}: canceled` : block.label,
              ),
              block.was
                ? h(
                    "p",
                    {
                      style: {
                        margin: "0 0 4px",
                        fontFamily: SANS,
                        fontSize: "14px",
                        color: P["ink-muted"],
                      },
                    },
                    "Was ",
                    h("s", null, block.was),
                  )
                : null,
              h(
                "p",
                {
                  style: {
                    margin: "0 0 16px",
                    fontFamily: SERIF,
                    fontSize: "28px",
                    lineHeight: "34px",
                    color: block.canceled ? P["ink-muted"] : P.ink,
                    textDecoration: block.canceled ? "line-through" : "none",
                  },
                },
                block.title,
              ),
              h(
                "table",
                { role: "presentation", cellPadding: 0, cellSpacing: 0, width: "100%" },
                h(
                  "tbody",
                  null,
                  block.rows.map((row, i) =>
                    h(
                      "tr",
                      { key: i },
                      h(
                        "td",
                        {
                          valign: "top",
                          style: {
                            width: "80px",
                            padding: "4px 16px 4px 0",
                            fontFamily: SANS,
                            fontSize: "15px",
                            lineHeight: "22px",
                            color: P["ink-muted"],
                          },
                        },
                        row.label,
                      ),
                      h(
                        "td",
                        {
                          valign: "top",
                          style: {
                            padding: "4px 0",
                            fontFamily: SANS,
                            fontSize: "15px",
                            lineHeight: "22px",
                            color: P.ink,
                            whiteSpace: "pre-line",
                          },
                        },
                        row.value,
                        row.detail
                          ? h(
                              "span",
                              {
                                style: {
                                  display: "block",
                                  fontSize: "13px",
                                  color: P["ink-muted"],
                                },
                              },
                              row.detail,
                            )
                          : null,
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      );
  }
}

function emailTree(content: EmailContent, brandName: string, accent: string) {
  return h(
    "html",
    { lang: "en", dir: "ltr" },
    h(
      "head",
      null,
      h("meta", { httpEquiv: "Content-Type", content: "text/html; charset=UTF-8" }),
      h("meta", { name: "viewport", content: "width=device-width, initial-scale=1" }),
      h("title", null, content.subject),
    ),
    h(
      "body",
      { style: { margin: 0, padding: 0, background: P.paper } },
      // The preview line: shown by mail apps in the list, hidden in the message.
      h(
        "div",
        {
          style: {
            display: "none",
            overflow: "hidden",
            lineHeight: "1px",
            opacity: 0,
            maxHeight: 0,
            maxWidth: 0,
          },
        },
        content.preview,
      ),
      h(
        "table",
        {
          role: "presentation",
          width: "100%",
          cellPadding: 0,
          cellSpacing: 0,
          style: { background: P.paper },
        },
        h(
          "tbody",
          null,
          h(
            "tr",
            null,
            h(
              "td",
              { align: "center", style: { padding: "32px 16px" } },
              h(
                "table",
                {
                  role: "presentation",
                  width: "100%",
                  cellPadding: 0,
                  cellSpacing: 0,
                  style: { maxWidth: "600px" },
                },
                h(
                  "tbody",
                  null,
                  h(
                    "tr",
                    null,
                    h(
                      "td",
                      {
                        style: {
                          borderTop: `3px solid ${accent}`,
                          borderBottom: `1px solid ${P.rule}`,
                          padding: "20px 0 16px",
                        },
                      },
                      h(
                        "p",
                        {
                          style: {
                            margin: 0,
                            fontFamily: SERIF,
                            fontSize: "22px",
                            lineHeight: "28px",
                            color: P.ink,
                          },
                        },
                        brandName,
                      ),
                    ),
                  ),
                  h(
                    "tr",
                    null,
                    h(
                      "td",
                      { style: { padding: "24px 0 8px" } },
                      content.blocks.map((b, i) => blockHtml(b, accent, i)),
                    ),
                  ),
                  h(
                    "tr",
                    null,
                    h(
                      "td",
                      {
                        style: {
                          borderTop: `1px solid ${P.rule}`,
                          padding: "16px 0 0",
                          fontFamily: SANS,
                          fontSize: "13px",
                          lineHeight: "20px",
                          color: P["ink-muted"],
                        },
                      },
                      content.footer,
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}

function blockText(block: Block): string {
  switch (block.type) {
    case "text":
    case "muted":
      return block.text;
    case "rule":
      return "----";
    case "button":
      return `${block.text}: ${safeHref(block.href)}`;
    case "link":
      return `${block.before ? `${block.before} ` : ""}${block.text}: ${safeHref(block.href)}`;
    case "card": {
      const lines = [
        block.canceled ? `${block.label.toUpperCase()}: CANCELED` : block.label.toUpperCase(),
      ];
      if (block.was) lines.push(`Was ${block.was}`);
      lines.push(block.title);
      for (const row of block.rows) {
        lines.push(`${row.label}: ${row.value}`);
        if (row.detail) lines.push(`  ${row.detail}`);
      }
      return lines.join("\n");
    }
  }
}

export function renderText(content: EmailContent, brandName: string): string {
  return [
    brandName,
    "",
    ...content.blocks.flatMap((b) => [blockText(b), ""]),
    content.footer,
    "",
  ].join("\n");
}

export type RenderedEmail = { subject: string; fromName: string; html: string; text: string };

export async function renderEmail(
  content: EmailContent,
  brand: { name: string; accentHex: string },
): Promise<RenderedEmail> {
  const html = await render(emailTree(content, brand.name, brand.accentHex));
  return {
    subject: content.subject,
    fromName: content.fromName,
    html,
    text: renderText(content, brand.name),
  };
}
