"use client";

// The accent color (PRD F17.2): typed as hex or picked, with the page's own button and link in it
// as you go. A color too light to read says so and offers the closest shade that works; the
// server checks the same rule again.

import { useState } from "react";
import type { CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { accentMessage } from "@/lib/dashboard/accent-message";
import { passingAccent, safeAccentHex } from "@/lib/tenant-colors";

export function AccentField({
  id,
  defaultValue,
  error,
}: {
  id: string;
  defaultValue: string;
  /** From the last save. It goes once the color changes. */
  error?: string;
}) {
  const [text, setText] = useState(defaultValue);
  const [refused, setRefused] = useState<{ error: string | undefined; text: string }>();
  // Remember which text the server's message was about.
  if (error !== refused?.error) setRefused({ error, text });

  const hex = safeAccentHex(text.trim().startsWith("#") ? text.trim() : `#${text.trim()}`);
  const suggestion = hex ? passingAccent(hex) : null;
  const message = suggestion
    ? accentMessage(suggestion)
    : refused?.text === text
      ? refused.error
      : undefined;
  const shown = hex ?? defaultValue;

  return (
    <div className="flex flex-col gap-4">
      {/* The same color twice: typed, or picked in the browser's own picker. Each follows the
          other, and both get the same check. */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
        <Input
          id={id}
          name="accentHex"
          label="Accent color"
          hint="For the button, links and selected time on your booking page."
          value={text}
          onChange={(e) => setText(e.target.value)}
          error={message}
          maxLength={9}
          autoComplete="off"
          spellCheck={false}
          required
        />
        <div className="pt-[28px]">
          <input
            type="color"
            aria-label="Pick the accent color"
            value={shown}
            onChange={(e) => setText(e.target.value)}
            className="size-12 cursor-pointer rounded-sm border border-border-input bg-paper-raised p-1"
          />
        </div>
      </div>
      {suggestion ? (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="self-start"
          onClick={() => setText(suggestion)}
        >
          Use {suggestion}
        </Button>
      ) : null}
      <div
        className="tenant-derived flex flex-wrap items-center gap-x-6 gap-y-3 border border-rule bg-paper p-4"
        // A color that is refused is never shown as if it were in use: the shade offered is.
        style={{ "--tenant-accent": suggestion ?? shown } as CSSProperties}
      >
        <span
          aria-hidden="true"
          className="inline-flex min-h-12 items-center rounded-md bg-accent px-5 text-on-dark"
        >
          Book appointment
        </span>
        <span aria-hidden="true" className="text-accent underline underline-offset-4">
          Change service
        </span>
      </div>
    </div>
  );
}
