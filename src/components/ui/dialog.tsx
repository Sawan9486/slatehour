"use client";

import { Dialog as RadixDialog } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Button } from "./button";
import { Icon } from "./icon";
import { TriangleAlert, X } from "./icons";

type DialogProps = {
  trigger?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  /** Buttons for the footer, primary last. */
  footer?: ReactNode;
  /** A message shown above the footer when the action failed. */
  error?: ReactNode;
};

// 200ms ease-out in, 150ms out (DESIGN.md section 10). Reduced motion turns both off globally.
const overlay =
  "fixed inset-0 z-40 bg-ink/40 data-[state=open]:animate-[fade-in_200ms_ease-out] data-[state=closed]:animate-[fade-out_150ms_ease-out]";
const content =
  "fixed top-1/2 left-1/2 z-50 flex max-h-[85dvh] w-[calc(100vw-32px)] max-w-form -translate-x-1/2 -translate-y-1/2 " +
  "flex-col gap-4 overflow-y-auto rounded-md bg-paper-raised p-6 shadow-2 " +
  "data-[state=open]:animate-[dialog-in_200ms_ease-out] data-[state=closed]:animate-[fade-out_150ms_ease-out]";

export function Dialog({
  trigger,
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  error,
}: DialogProps) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      {trigger ? <RadixDialog.Trigger asChild>{trigger}</RadixDialog.Trigger> : null}
      <RadixDialog.Portal>
        <RadixDialog.Overlay className={overlay} />
        <RadixDialog.Content
          className={content}
          {...(description ? {} : { "aria-describedby": undefined })}
        >
          <div className="flex items-start justify-between gap-4">
            <RadixDialog.Title className="font-display text-lg">{title}</RadixDialog.Title>
            <RadixDialog.Close asChild>
              <button
                type="button"
                className="-m-2 flex size-12 items-center justify-center rounded-md md:size-10 text-ink-muted hover:bg-paper-sunk hover:text-ink"
              >
                <Icon icon={X} label="Close" size={20} />
              </button>
            </RadixDialog.Close>
          </div>
          {description ? (
            <RadixDialog.Description className="text-ink-muted">
              {description}
            </RadixDialog.Description>
          ) : null}
          {children}
          {error ? (
            <p
              role="alert"
              className="flex items-start gap-2 bg-error-wash px-3 py-2 text-sm text-error"
            >
              <span className="flex h-5 items-center">
                <Icon icon={TriangleAlert} />
              </span>
              <span className="text-ink">{error}</span>
            </p>
          ) : null}
          {footer ? <div className="flex flex-wrap justify-end gap-3 pt-2">{footer}</div> : null}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

export function DialogCancel({ children = "Keep it" }: { children?: ReactNode }) {
  return (
    <RadixDialog.Close asChild>
      <Button variant="secondary">{children}</Button>
    </RadixDialog.Close>
  );
}

/** The dialog's look, without the portal, for /styleguide and screenshots. */
export function DialogSurface({
  title,
  children,
  footer,
  className,
}: {
  title: string;
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-label={title}
      className={cn(
        "flex w-full max-w-form flex-col gap-4 rounded-md bg-paper-raised p-6 shadow-2",
        className,
      )}
    >
      <p className="font-display text-lg">{title}</p>
      {children}
      {footer ? <div className="flex flex-wrap justify-end gap-3 pt-2">{footer}</div> : null}
    </section>
  );
}
