"use client";

// The rail's links and the phone's bottom tabs, marked with aria-current from the URL.
import { Dialog as RadixDialog } from "radix-ui";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/ui/icon";
import { Ellipsis, X } from "@/components/ui/icons";
import { isCurrent, navFor, OUTBOX, type NavItem } from "./nav";

type Props = {
  base: string;
  memberRole: "owner" | "staff";
  /** Today's emails in the outbox (demo mode), or null to show no count. */
  outboxCount: number | null;
  /** For /styleguide: the path to mark as current instead of the URL's. */
  pathname?: string;
};

function OutboxCount({ count }: { count: number | null }) {
  if (count === null) return null;
  return (
    <span className="num ml-auto text-xs text-ink-muted @max-[120px]:hidden">
      {count}
      <span className="sr-only"> today</span>
    </span>
  );
}

function RailLink({
  item,
  base,
  pathname,
  extra,
}: {
  item: NavItem;
  base: string;
  pathname: string;
  extra?: ReactNode;
}) {
  const current = isCurrent(pathname, base, item);
  return (
    <a
      href={base + item.path}
      aria-current={current ? "page" : undefined}
      title={item.label}
      className={cn(
        "flex min-h-12 items-center gap-3 border-l-3 px-3 text-sm focus-visible:focus-ring",
        current
          ? "border-rail-mark bg-rail-current font-medium text-ink"
          : "border-transparent text-ink-muted hover:bg-paper-sunk hover:text-ink",
      )}
    >
      <Icon icon={item.icon} size={16} />
      <span className="@max-[120px]:sr-only">{item.label}</span>
      {extra}
    </a>
  );
}

/** The left rail's sections and the outbox below a rule. */
export function RailNav({ base, memberRole, outboxCount, pathname: shown }: Props) {
  const url = usePathname();
  const pathname = shown ?? url;
  return (
    <nav aria-label="Dashboard" className="flex flex-col gap-1">
      {navFor(memberRole).map((item) => (
        <RailLink key={item.key} item={item} base={base} pathname={pathname} />
      ))}
      <div className="my-2 border-t border-rule" />
      <RailLink
        item={OUTBOX}
        base={base}
        pathname={pathname}
        extra={<OutboxCount count={outboxCount} />}
      />
    </nav>
  );
}

/** Four tabs and More, fixed to the bottom of a phone screen. */
export function BottomTabs({
  base,
  memberRole,
  outboxCount,
  more,
  pathname: shown,
  className,
}: Props & { more: ReactNode; className?: string }) {
  const url = usePathname();
  const pathname = shown ?? url;
  const [open, setOpen] = useState(false);
  const items = navFor(memberRole);
  const tabs = items.filter((i) => i.tab);
  const rest = [...items.filter((i) => !i.tab), OUTBOX];
  const moreCurrent = rest.some((i) => isCurrent(pathname, base, i));
  const tabClass = (current: boolean) =>
    cn(
      "flex min-h-12 flex-1 flex-col items-center justify-center gap-1 py-2 text-xs focus-visible:focus-ring",
      current ? "font-medium text-primary" : "text-ink-muted",
    );
  return (
    <nav
      aria-label="Dashboard"
      data-tab-bar={className === undefined ? "" : undefined}
      className={cn(
        "flex border-t border-rule bg-paper-raised",
        className ?? "fixed inset-x-0 bottom-0 z-30 pb-[env(safe-area-inset-bottom)] lg:hidden",
      )}
    >
      {tabs.map((item) => {
        const current = isCurrent(pathname, base, item);
        return (
          <a
            key={item.key}
            href={base + item.path}
            aria-current={current ? "page" : undefined}
            className={tabClass(current)}
          >
            <Icon icon={item.icon} size={20} />
            {item.label}
          </a>
        );
      })}
      <RadixDialog.Root open={open} onOpenChange={setOpen}>
        <RadixDialog.Trigger asChild>
          <button
            type="button"
            className={tabClass(moreCurrent)}
            aria-current={moreCurrent ? "page" : undefined}
          >
            <Icon icon={Ellipsis} size={20} />
            More
          </button>
        </RadixDialog.Trigger>
        <RadixDialog.Portal>
          <RadixDialog.Overlay className="fixed inset-0 z-40 bg-ink/20" />
          <RadixDialog.Content
            aria-describedby={undefined}
            className="fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col overflow-y-auto rounded-t-lg bg-paper-raised pb-[env(safe-area-inset-bottom)] shadow-2"
          >
            <div className="flex items-center justify-between border-b border-rule px-4 py-2">
              <RadixDialog.Title className="font-display text-lg">More</RadixDialog.Title>
              <RadixDialog.Close asChild>
                <button
                  type="button"
                  className="flex size-12 items-center justify-center text-ink-muted hover:text-ink"
                >
                  <Icon icon={X} label="Close" size={20} />
                </button>
              </RadixDialog.Close>
            </div>
            <ul className="flex flex-col py-2">
              {rest.map((item) => {
                const current = isCurrent(pathname, base, item);
                return (
                  <li key={item.key}>
                    <a
                      href={base + item.path}
                      aria-current={current ? "page" : undefined}
                      className={cn(
                        "flex min-h-12 items-center gap-3 border-l-3 px-4 text-base focus-visible:focus-ring",
                        current
                          ? "border-primary bg-primary-wash font-medium"
                          : "border-transparent",
                      )}
                    >
                      <Icon icon={item.icon} size={20} />
                      {item.label}
                      {item.key === "outbox" ? <OutboxCount count={outboxCount} /> : null}
                    </a>
                  </li>
                );
              })}
            </ul>
            <div className="border-t border-rule px-4 py-4">{more}</div>
          </RadixDialog.Content>
        </RadixDialog.Portal>
      </RadixDialog.Root>
    </nav>
  );
}
