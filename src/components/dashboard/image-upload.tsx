"use client";

// One uploaded picture (PRD F17.1): what's there now, choose another, or remove it. Without a
// store on the server the controls aren't shown, and a plain sentence says why.

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import {
  removeImageAction,
  saveImageAction,
  type SettingsState,
} from "@/app/dashboard/[slug]/settings/actions";
import { Button } from "@/components/ui/button";
import { controlClasses, describedBy, Field, fieldIds } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";

export type ImageUploadProps = {
  slug: string;
  kind: "logo" | "cover";
  /** The picture in use, or null for the drawn one. */
  url: string | null;
  /** "SVG or PNG, up to 200 KB" */
  rule: string;
  accept: string;
  maxBytes: number;
  /** False: uploads are switched off on this server. */
  enabled: boolean;
};

export function ImageUpload(props: ImageUploadProps) {
  const { slug, kind, url, enabled } = props;
  const name = kind === "logo" ? "Logo" : "Cover photo";
  const router = useRouter();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string>();
  const [busy, startTransition] = useTransition();
  const id = `up-${kind}`;
  const ids = fieldIds(id, props.rule, error);

  function run(work: () => Promise<SettingsState>) {
    startTransition(async () => {
      setError(undefined);
      const r = await work().catch((): SettingsState => ({
        ok: false,
        code: "ERROR",
        message: "That didn't work. Try again.",
      }));
      if (!r.ok) return setError(r.message);
      if (input.current) input.current.value = "";
      toast("success", r.message);
      router.refresh();
    });
  }
  function save() {
    const file = input.current?.files?.[0];
    if (!file) return setError("Choose a file first.");
    // The server checks again; this saves sending a file it would refuse.
    if (file.size > props.maxBytes) {
      return setError(`That file is too big: ${props.maxBytes / 1024} KB is the most.`);
    }
    const form = new FormData();
    form.set("file", file);
    run(() => saveImageAction(slug, kind, form));
  }

  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-base font-medium">{name}</h3>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- a small file of our own, as it is
        <img
          src={url}
          alt={`${name} in use`}
          className={
            kind === "logo"
              ? "size-24 border border-rule bg-paper object-contain p-2"
              : "h-32 w-full max-w-form border border-rule object-cover"
          }
        />
      ) : (
        <p className="text-sm text-ink-muted">
          {kind === "logo"
            ? "Your booking page shows the drawn mark."
            : "Your booking page shows a plain band in your accent color."}
        </p>
      )}
      {enabled ? (
        <>
          <Field
            ids={ids}
            label={`Choose a ${kind === "logo" ? "logo" : "cover photo"}`}
            hint={props.rule}
            error={error}
          >
            <input
              ref={input}
              id={id}
              type="file"
              accept={props.accept}
              aria-invalid={error ? true : undefined}
              aria-describedby={describedBy(ids)}
              onChange={() => setError(undefined)}
              className={`${controlClasses} py-2 text-sm file:mr-3 file:min-h-8 file:rounded-sm file:border file:border-solid file:border-border-input file:bg-paper file:px-3 file:text-ink`}
            />
          </Field>
          <div className="flex flex-wrap gap-3">
            <Button type="button" variant="secondary" size="sm" loading={busy} onClick={save}>
              Upload {kind === "logo" ? "logo" : "cover"}
            </Button>
            {url ? (
              <Button
                type="button"
                variant="quiet"
                size="sm"
                disabled={busy}
                onClick={() => run(() => removeImageAction(slug, kind))}
              >
                Remove {kind === "logo" ? "logo" : "cover"}
              </Button>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
