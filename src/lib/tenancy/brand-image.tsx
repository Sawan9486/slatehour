// The pictures made from a business's branding (PRD F17.4): its favicon and the card shown when a
// link to it is shared. Drawn on request from the logo (or the drawn mark), the name and the
// accent, so a change in Settings shows without a build.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import { env } from "@/env";
import { SlatehourMark } from "@/components/brand/marks";
import { TenantMark } from "@/components/booking/tenant-mark";
import { EMAIL_PALETTE } from "@/lib/email/palette.generated";
import { addressLine } from "@/lib/public/address";
import { CONTENT_TYPES } from "@/lib/uploads/image";
import { uploadStorage } from "@/lib/uploads/storage";
import { openImage } from "@/lib/uploads/tenant-images";
import type { ResolvedTenant } from "./resolve-tenant";

const headers = { "cache-control": "public, max-age=3600" };
const OG_SIZE = { width: 1200, height: 630 };
const ICON_SIZE = { width: 64, height: 64 };

/** The heading rule: the last two words stay together, so no line is one lone word. */
const wholeTail = (name: string) => name.replace(/ (\S+)$/, "\u00a0$1");

/** The uploaded logo as a data: address for the renderer, or null. It never reaches a page. */
async function logoData(tenant: ResolvedTenant): Promise<string | null> {
  const file = tenant.logoUrl?.split("/").at(-1);
  if (!file) return null;
  const image = await openImage(uploadStorage(env), tenant, file).catch(() => null);
  if (!image) return null;
  return `data:${CONTENT_TYPES[image.type]};base64,${Buffer.from(image.bytes).toString("base64")}`;
}

function Mark({
  tenant,
  logo,
  size,
}: {
  tenant: ResolvedTenant;
  logo: string | null;
  size: number;
}) {
  return logo ? (
    // eslint-disable-next-line @next/next/no-img-element -- drawn by the image renderer, not a page
    <img src={logo} alt="" width={size} height={size} style={{ objectFit: "contain" }} />
  ) : (
    <div style={{ display: "flex", width: size, height: size }}>
      {TenantMark({ slug: tenant.slug, size })}
    </div>
  );
}

/** Tries the uploaded logo; a file the renderer can't draw falls back to the drawn mark. */
async function draw(
  tenant: ResolvedTenant,
  make: (logo: string | null) => Promise<ImageResponse> | ImageResponse,
): Promise<Response> {
  const logo = await logoData(tenant);
  for (const candidate of logo ? [logo, null] : [null]) {
    try {
      const bytes = await (await make(candidate)).arrayBuffer();
      if (bytes.byteLength > 0) {
        return new Response(bytes, { headers: { ...headers, "content-type": "image/png" } });
      }
    } catch {
      // Next candidate.
    }
  }
  return new Response("Not found", { status: 404 });
}

export function tenantIcon(tenant: ResolvedTenant): Promise<Response> {
  return draw(
    tenant,
    (logo) =>
      new ImageResponse(
        <div
          style={{
            display: "flex",
            width: "100%",
            height: "100%",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 8,
            background: logo ? EMAIL_PALETTE["paper-raised"] : tenant.accentHex,
            color: EMAIL_PALETTE["on-dark"],
          }}
        >
          <Mark tenant={tenant} logo={logo} size={logo ? 60 : 50} />
        </div>,
        ICON_SIZE,
      ),
  );
}

export async function tenantCard(tenant: ResolvedTenant): Promise<Response> {
  // Newsreader, as on the page. The renderer needs a TTF, which next/font doesn't keep.
  const serif = await newsreader();
  const muted = EMAIL_PALETTE["ink-muted"];
  return draw(
    tenant,
    (logo) =>
      new ImageResponse(
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            width: "100%",
            height: "100%",
            padding: "72px 80px 64px",
            background: EMAIL_PALETTE.paper,
            borderLeft: `24px solid ${tenant.accentHex}`,
            color: EMAIL_PALETTE.ink,
            fontFamily: "Newsreader",
          }}
        >
          <div style={{ display: "flex", color: tenant.accentHex }}>
            <Mark tenant={tenant} logo={logo} size={132} />
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontSize: 88, lineHeight: 1.05 }}>
              {wholeTail(tenant.name)}
            </div>
            <div style={{ display: "flex", marginTop: 20, fontSize: 34, color: muted }}>
              {addressLine(tenant.address)}
            </div>
          </div>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              borderTop: `2px solid ${EMAIL_PALETTE.rule}`,
              paddingTop: 28,
              fontSize: 30,
            }}
          >
            <span style={{ color: tenant.accentHex }}>Book an appointment online</span>
            <span style={{ color: muted }}>Slatehour demo</span>
          </div>
        </div>,
        { ...OG_SIZE, fonts: [{ name: "Newsreader", data: serif, weight: 500, style: "normal" }] },
      ),
  );
}

const newsreader = () => readFile(path.join(process.cwd(), "assets/fonts/Newsreader-Medium.ttf"));

/** Slatehour's own icon and share card, made at build time. */
export function siteIcon(): ImageResponse {
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        width: "100%",
        height: "100%",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 8,
        background: EMAIL_PALETTE.ink,
        color: EMAIL_PALETTE["on-dark"],
      }}
    >
      {SlatehourMark({ width: 48, height: 48 })}
    </div>,
    ICON_SIZE,
  );
}

export async function siteCard(): Promise<ImageResponse> {
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        width: "100%",
        height: "100%",
        padding: "72px 80px 64px",
        background: EMAIL_PALETTE.paper,
        color: EMAIL_PALETTE.ink,
        fontFamily: "Newsreader",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 20, fontSize: 40 }}>
        {SlatehourMark({ width: 56, height: 56 })}
        Slatehour
      </div>
      <div style={{ display: "flex", flexDirection: "column", fontSize: 84, lineHeight: 1.08 }}>
        <span>An appointment book</span>
        <span>for small businesses</span>
      </div>
      <div
        style={{
          display: "flex",
          borderTop: `2px solid ${EMAIL_PALETTE.rule}`,
          paddingTop: 28,
          fontSize: 30,
          color: EMAIL_PALETTE["ink-muted"],
        }}
      >
        A working demo with two fictional businesses
      </div>
    </div>,
    {
      ...OG_SIZE,
      fonts: [{ name: "Newsreader", data: await newsreader(), weight: 500, style: "normal" }],
    },
  );
}
