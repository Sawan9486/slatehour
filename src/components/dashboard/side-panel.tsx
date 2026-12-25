"use client";

import { Dialog as RadixDialog } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/ui/icon";
import { X } from "@/components/ui/icons";

const panel =
  "fixed inset-y-0 right-0 z-50 flex w-full max-w-flow flex-col overflow-y-auto bg-paper-raised shadow-2 " +
  "data-[state=open]:animate-[panel-in_200ms_ease-out] data-[state=closed]:animate-[fade-out_150ms_ease-out]";

/** Slides in from the right over the calendar: 200ms in, 150ms out. */
export function SidePanel({
  trigger,
  title,
  children,
  open,
  onOpenChange,
}: {
  trigger?: ReactNode;
  title: string;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      {trigger ? <RadixDialog.Trigger asChild>{trigger}</RadixDialog.Trigger> : null}
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-40 bg-ink/20 data-[state=open]:animate-[fade-in_200ms_ease-out]" />
        <RadixDialog.Content className={panel} aria-describedby={undefined}>
          <PanelHeader title={<RadixDialog.Title>{title}</RadixDialog.Title>}>
            <RadixDialog.Close asChild>
              <button
                type="button"
                className="flex size-12 items-center justify-center rounded-md md:size-10 text-ink-muted hover:bg-paper-sunk hover:text-ink"
              >
                <Icon icon={X} label="Close panel" size={20} />
              </button>
            </RadixDialog.Close>
          </PanelHeader>
          <div className="p-6">{children}</div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

function PanelHeader({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-rule px-6 py-4">
      <div className="font-display text-lg">{title}</div>
      {children}
    </div>
  );
}

/** The panel's look without the portal, for /styleguide. */
export function SidePanelSurface({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-label={title}
      className={cn("flex w-full flex-col bg-paper-raised shadow-2", className)}
    >
      <PanelHeader title={title} />
      <div className="p-6">{children}</div>
    </section>
  );
}
