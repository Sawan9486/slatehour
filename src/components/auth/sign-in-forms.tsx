"use client";

// The sign-in buttons and form call Better Auth's HTTP endpoints (not server functions), so the
// rate limits, origin checks and allowlist in front of them always apply.

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { useEarly } from "@/components/early/use-early";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { ChevronRight, LogOut, Mail } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";

const LIMITED = "Too many sign-in attempts from here. Wait a minute, then try again.";
const FAILED = "That didn't work. Try again in a moment.";

async function post(path: string, body: unknown): Promise<Response> {
  return fetch(`/api/auth${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    credentials: "same-origin",
  });
}

export function DemoSignIn({
  accounts,
  preview,
}: {
  accounts: { key: string; label: string; next: string }[];
  /** /styleguide only: start in the rate-limited state. */
  preview?: "limited";
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(preview === "limited" ? LIMITED : null);

  const early = useEarly("sign-in");

  async function signIn(key: string, next: string) {
    setBusy(key);
    setMessage(null);
    try {
      const response = await post("/sign-in/demo", { account: key });
      if (response.ok) {
        window.location.assign(next);
        return;
      }
      setMessage(response.status === 429 ? LIMITED : FAILED);
    } catch {
      setMessage(FAILED);
    }
    setBusy(null);
  }

  return (
    <div>
      <ul className="border-t border-rule">
        {accounts.map((a) => (
          <li key={a.key} className="border-b border-rule">
            <button
              type="button"
              {...early}
              onClick={(e) => {
                e.preventDefault();
                void signIn(a.key, a.next);
              }}
              disabled={busy !== null}
              aria-busy={busy === a.key || undefined}
              className="flex min-h-12 w-full items-center justify-between gap-4 px-2 py-3 text-left hover:bg-paper-sunk focus-visible:focus-ring disabled:cursor-wait"
            >
              <span>{a.label}</span>
              <Icon icon={ChevronRight} />
            </button>
          </li>
        ))}
      </ul>
      <p role="alert" className="mt-3 min-h-6 text-sm text-error">
        {message}
      </p>
    </div>
  );
}

/**
 * One click into a demo account, from the home page. A real link to the sign-in page, so it still
 * works before the script has loaded, and when signing in from here is refused.
 */
export function DemoLink({
  account,
  next,
  className,
  children,
}: {
  account: string;
  next: string;
  className?: string;
  children: ReactNode;
}) {
  const href = `/signin?next=${encodeURIComponent(next)}`;
  const [busy, setBusy] = useState(false);
  async function open(event: MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    const signedIn = await post("/sign-in/demo", { account }).then(
      (r) => r.ok,
      () => false,
    );
    window.location.assign(signedIn ? next : href);
  }
  return (
    <a
      href={href}
      onClick={(e) => void open(e)}
      aria-busy={busy || undefined}
      className={className}
    >
      {children}
    </a>
  );
}

export function MagicLinkForm({
  next,
  preview,
}: {
  next: string;
  /** /styleguide only: start in the sent state. */
  preview?: "sent";
}) {
  const id = useId();
  const [state, setState] = useState<"idle" | "busy" | "sent">(preview ?? "idle");
  const [message, setMessage] = useState<string | null>(null);

  const early = useEarly("form");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get("email") ?? "");
    setState("busy");
    setMessage(null);
    try {
      const response = await post("/sign-in/magic-link", { email, callbackURL: next });
      if (response.ok) {
        setState("sent");
        return;
      }
      setMessage(response.status === 429 ? LIMITED : FAILED);
    } catch {
      setMessage(FAILED);
    }
    setState("idle");
  }

  if (state === "sent") {
    return (
      <p role="status" className="text-sm">
        If that address can sign in, a link is on its way. It works once, for 10 minutes.
      </p>
    );
  }
  return (
    <form {...early} onSubmit={(e) => void submit(e)} noValidate={false} className="space-y-4">
      <Input
        id={`${id}-email`}
        name="email"
        type="email"
        autoComplete="email"
        required
        label="Email"
      />
      <Button type="submit" icon={Mail} loading={state === "busy"}>
        Email me a sign-in link
      </Button>
      <p role="alert" className="min-h-6 text-sm text-error">
        {message}
      </p>
    </form>
  );
}

/** `labelClassName` lets the dashboard rail hide the word at icon width (it stays the name). */
export function SignOutButton({
  labelClassName,
  className,
}: { labelClassName?: string; className?: string } = {}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function signOut() {
    setBusy(true);
    setFailed(false);
    try {
      const response = await post("/sign-out", {});
      if (response.ok) {
        router.replace("/signin");
        router.refresh();
        return;
      }
    } catch {
      // fall through
    }
    setFailed(true);
    setBusy(false);
  }
  return (
    <div>
      <Button
        variant="secondary"
        icon={LogOut}
        loading={busy}
        onClick={() => void signOut()}
        className={className}
      >
        <span className={labelClassName}>Sign out</span>
      </Button>
      <p role="alert" className="mt-2 min-h-6 text-sm text-error">
        {failed ? FAILED : null}
      </p>
    </div>
  );
}
