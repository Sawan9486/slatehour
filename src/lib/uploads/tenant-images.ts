// A business's own logo and cover (PRD F17.1): checked, stored under a fresh key, and named in
// its row as /b/{slug}/media/{file}. There is at most one of each: the one it replaces is
// deleted, and the nightly demo reset deletes them all (lib/jobs/reset-demo.ts).

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Tx } from "@/lib/db";
import { tenants } from "@/lib/db/schema";
import { CONTENT_TYPES, readImage, type ImageKind, type ImageType } from "./image";
import { UPLOAD_KEY, type UploadStorage } from "./storage";

export type ImageDeps = {
  storage: UploadStorage;
  withTenant: <T>(tenantId: string, fn: (tx: Tx) => Promise<T>) => Promise<T>;
};
type Tenant = { id: string; slug: string };

const COLUMN = { logo: "logoUrl", cover: "coverUrl" } as const;
const urlOf = (slug: string, key: string) => `/b/${slug}/media/${key.split("/")[1]}`;

/** The key behind a stored address, or null for one that isn't an upload of this business. */
export function keyOf(tenant: Tenant, url: string | null): string | null {
  const start = `/b/${tenant.slug}/media/`;
  const key = url?.startsWith(start) ? `${tenant.id}/${url.slice(start.length)}` : null;
  return key && UPLOAD_KEY.test(key) ? key : null;
}

/** Points the row at a new image (or none) and returns the address it had. */
async function swap(
  deps: ImageDeps,
  tenant: Tenant,
  kind: ImageKind,
  url: string | null,
): Promise<string | null> {
  const column = COLUMN[kind];
  return deps.withTenant(tenant.id, async (tx) => {
    const [before] = await tx
      .select({ url: tenants[column] })
      .from(tenants)
      .where(eq(tenants.id, tenant.id))
      .for("update");
    if (!before) throw new Error("No such tenant.");
    await tx
      .update(tenants)
      .set({ [column]: url, updatedAt: new Date() })
      .where(eq(tenants.id, tenant.id));
    return before.url;
  });
}

async function discard(deps: ImageDeps, tenant: Tenant, url: string | null): Promise<void> {
  const key = keyOf(tenant, url);
  if (!key) return;
  // A file left behind is unreachable, and the nightly reset clears it.
  await deps.storage.remove([key]).catch(() => console.error("An old upload couldn't be deleted."));
}

export async function saveImage(
  deps: ImageDeps,
  tenant: Tenant,
  kind: ImageKind,
  file: { name: string; bytes: Uint8Array },
): Promise<{ ok: true; dropped: boolean } | { ok: false; message: string }> {
  const image = readImage(kind, file.name, file.bytes);
  if (!image.ok) return image;
  const key = `${tenant.id}/${kind}-${randomUUID()}.${image.type}`;
  await deps.storage.put(key, image.bytes);
  let old: string | null;
  try {
    old = await swap(deps, tenant, kind, urlOf(tenant.slug, key));
  } catch (error) {
    await discard(deps, tenant, urlOf(tenant.slug, key));
    throw error;
  }
  await discard(deps, tenant, old);
  return { ok: true, dropped: image.dropped };
}

export async function removeImage(deps: ImageDeps, tenant: Tenant, kind: ImageKind): Promise<void> {
  await discard(deps, tenant, await swap(deps, tenant, kind, null));
}

/**
 * The image behind /b/{slug}/media/{file}, or null. Only a file this business's row names right
 * now is served: another business's, an old one or a made-up name is the same 404.
 */
export async function openImage(
  storage: UploadStorage | null,
  tenant: Tenant & { logoUrl: string | null; coverUrl: string | null },
  file: string,
): Promise<{ type: ImageType; bytes: Uint8Array<ArrayBuffer> } | null> {
  const url = `/b/${tenant.slug}/media/${file}`;
  if (url !== tenant.logoUrl && url !== tenant.coverUrl) return null;
  const key = keyOf(tenant, url);
  const bytes = key && storage ? await storage.get(key) : null;
  return bytes ? { type: key!.split(".")[1] as ImageType, bytes } : null;
}

/**
 * For an image and nothing else, whoever opens it and however: the exact type, no guessing, and
 * a policy under which a document runs no script, loads nothing and has no origin.
 */
export function imageHeaders(type: ImageType): Record<string, string> {
  return {
    "content-type": CONTENT_TYPES[type],
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
    "cross-origin-resource-policy": "same-origin",
    // The name changes with every upload; an hour, because the demo's are deleted each night.
    "cache-control": "public, max-age=3600",
  };
}
