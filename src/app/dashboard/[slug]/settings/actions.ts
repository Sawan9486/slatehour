"use server";

// Settings (PRD F17): owner only, the role checked first. The business is the signed-in owner's
// own; nothing in the form can name another.

import { env } from "@/env";
import { withTenant } from "@/lib/db";
import { accessFailure, actionAccess } from "@/lib/dashboard/access";
import type { Fields } from "@/lib/dashboard/forms";
import { parseSettings, saveSettings } from "@/lib/dashboard/settings";
import type { ImageKind } from "@/lib/uploads/image";
import { uploadStorage } from "@/lib/uploads/storage";
import { removeImage, saveImage } from "@/lib/uploads/tenant-images";

type Failure = {
  ok: false;
  code: string;
  message: string;
  fieldErrors?: Record<string, string>;
  /** A close accent that passes the contrast rule. */
  suggestion?: string;
};
export type SettingsState = { ok: true; message: string } | Failure;

function unexpected(error: unknown): Failure {
  const denied = accessFailure(error);
  if (denied) return denied;
  console.error("Settings action failed:", error instanceof Error ? error.name : "unknown");
  return { ok: false, code: "ERROR", message: "Something went wrong. Try again." };
}
const OFF: Failure = {
  ok: false,
  code: "NOT_CONFIGURED",
  message: "Uploads are switched off on this demo.",
};
const kindOf = (kind: string): ImageKind | null =>
  kind === "logo" || kind === "cover" ? kind : null;

export async function saveSettingsAction(slug: string, form: FormData): Promise<SettingsState> {
  try {
    const access = await actionAccess(slug, "owner");
    const fields: Fields = {};
    for (const [k, v] of form.entries()) if (typeof v === "string") fields[k] = v;
    const parsed = parseSettings(fields);
    if (!parsed.ok) {
      return { ...parsed, code: "VALIDATION", message: "Check the highlighted fields." };
    }
    await withTenant(access.tenantId, (tx) =>
      saveSettings(tx, access.tenantId, parsed.value, new Date()),
    );
    return { ok: true, message: "Settings saved." };
  } catch (error) {
    return unexpected(error);
  }
}

export async function saveImageAction(
  slug: string,
  kindName: string,
  form: FormData,
): Promise<SettingsState> {
  try {
    const access = await actionAccess(slug, "owner");
    const storage = uploadStorage(env);
    if (!storage) return OFF;
    const kind = kindOf(kindName);
    const file = form.get("file");
    if (!kind || !(file instanceof File) || file.size === 0) {
      return { ok: false, code: "VALIDATION", message: "Choose a file first." };
    }
    const tenant = { id: access.tenantId, slug: access.tenantSlug };
    const r = await saveImage({ storage, withTenant }, tenant, kind, {
      name: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
    });
    if (!r.ok) return { ...r, code: "VALIDATION" };
    const saved = kind === "logo" ? "Logo saved." : "Cover saved.";
    return {
      ok: true,
      message: r.dropped
        ? `${saved} Some parts of the SVG aren't allowed and were left out: check how it looks.`
        : saved,
    };
  } catch (error) {
    return unexpected(error);
  }
}

export async function removeImageAction(slug: string, kindName: string): Promise<SettingsState> {
  try {
    const access = await actionAccess(slug, "owner");
    const storage = uploadStorage(env);
    if (!storage) return OFF;
    const kind = kindOf(kindName);
    if (!kind) return { ok: false, code: "NOT_FOUND", message: "There's nothing to remove." };
    await removeImage(
      { storage, withTenant },
      { id: access.tenantId, slug: access.tenantSlug },
      kind,
    );
    return { ok: true, message: kind === "logo" ? "Logo removed." : "Cover removed." };
  } catch (error) {
    return unexpected(error);
  }
}
