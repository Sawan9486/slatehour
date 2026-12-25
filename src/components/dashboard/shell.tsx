// The dashboard frame (DESIGN.md section 7): a dark 224px left rail that becomes icons at 1024px,
// bottom tabs with More on a phone, and the business switcher only for people in more than one.
import type { ReactNode } from "react";
import { SignOutButton } from "@/components/auth/sign-in-forms";
import { keepTail } from "@/components/ui/keep";
import type { Membership } from "@/lib/auth/require-role";
import { cn } from "@/lib/cn";
import { BottomTabs, RailNav } from "./shell-nav";

type ShellProps = {
  base: string;
  tenantName: string;
  memberRole: "owner" | "staff";
  userLabel: string;
  memberships: Membership[];
  currentSlug: string;
  outboxCount: number | null;
  children: ReactNode;
};

function Switcher({
  memberships,
  currentSlug,
}: {
  memberships: Membership[];
  currentSlug: string;
}) {
  if (memberships.length < 2) return null;
  return (
    <details className="group text-sm">
      <summary className="flex min-h-12 cursor-pointer list-none items-center text-ink-muted underline-offset-4 hover:text-ink hover:underline focus-visible:focus-ring [&::-webkit-details-marker]:hidden">
        Switch business
      </summary>
      <ul className="mt-2 flex flex-col border-y border-rule">
        {memberships.map((m) => (
          <li key={m.tenantId}>
            <a
              href={`/dashboard/${m.tenantSlug}`}
              aria-current={m.tenantSlug === currentSlug ? "true" : undefined}
              className="flex min-h-12 items-center justify-between gap-2 px-2 hover:bg-paper-sunk focus-visible:focus-ring aria-[current=true]:font-medium"
            >
              <span>{m.tenantName}</span>
              <span className="text-xs text-ink-muted">
                {m.role === "owner" ? "Owner" : "Staff"}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Who({ userLabel, memberRole }: { userLabel: string; memberRole: "owner" | "staff" }) {
  return (
    <p className="text-xs text-ink-muted">
      {userLabel}, {memberRole === "owner" ? "owner" : "staff"}
    </p>
  );
}

/** The left rail: business, switcher, sections, outbox, who is signed in. */
export function Rail({
  base,
  tenantName,
  memberRole,
  userLabel,
  memberships,
  currentSlug,
  outboxCount,
  pathname,
  className,
}: Omit<ShellProps, "children"> & { pathname?: string; className?: string }) {
  return (
    <aside
      aria-label="Business and sections"
      className={cn(
        "@container flex shrink-0 flex-col gap-6 overflow-y-auto border-r border-rule bg-rail py-4 text-ink on-rail",
        className,
      )}
    >
      <div className="flex flex-col gap-2 px-3 @max-[120px]:hidden">
        <p className="font-display text-lg">{keepTail(tenantName)}</p>
        <Switcher memberships={memberships} currentSlug={currentSlug} />
      </div>
      <RailNav base={base} memberRole={memberRole} outboxCount={outboxCount} pathname={pathname} />
      <div className="mt-auto flex flex-col gap-2 px-3 @max-[120px]:items-center @max-[120px]:px-0">
        <div className="@max-[120px]:hidden">
          <Who userLabel={userLabel} memberRole={memberRole} />
        </div>
        <SignOutButton
          labelClassName="@max-[120px]:sr-only"
          className="@max-[120px]:size-12 @max-[120px]:px-0"
        />
      </div>
    </aside>
  );
}

/** What the phone's More sheet holds below the sections. */
export function MoreFooter({
  memberships,
  currentSlug,
  userLabel,
  memberRole,
}: Pick<ShellProps, "memberships" | "currentSlug" | "userLabel" | "memberRole">) {
  return (
    <div className="flex flex-col gap-3">
      <Switcher memberships={memberships} currentSlug={currentSlug} />
      <Who userLabel={userLabel} memberRole={memberRole} />
      <SignOutButton />
    </div>
  );
}

export function DashboardShell({ children, ...props }: ShellProps) {
  return (
    <div className="lg:flex">
      <Rail {...props} className="sticky top-0 hidden h-dvh lg:flex lg:w-16 xl:w-rail" />
      <div className="min-w-0 flex-1 pb-20 lg:pb-0">
        <header className="border-b border-rule bg-paper-raised px-4 py-3 lg:hidden">
          <p className="font-display text-lg">{keepTail(props.tenantName)}</p>
        </header>
        {children}
      </div>
      <BottomTabs
        base={props.base}
        memberRole={props.memberRole}
        outboxCount={props.outboxCount}
        more={<MoreFooter {...props} />}
      />
    </div>
  );
}
