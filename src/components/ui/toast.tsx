"use client";

import { Toast as RadixToast } from "radix-ui";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";
import { Icon } from "./icon";
import { Check, TriangleAlert, X } from "./icons";

export type ToastTone = "success" | "error";
type ToastItem = { id: number; tone: ToastTone; message: string; open: boolean };

const ToastContext = createContext<(tone: ToastTone, message: string) => void>(() => {});

/** Exit fade length (DESIGN.md section 10). */
const EXIT_MS = 150;
/** Fallback removal if no animationend arrives (a missed event, or an unusual reduced-motion setup). */
const EXIT_FALLBACK_MS = EXIT_MS + 250;

/**
 * Wrap the app once. Toasts auto-dismiss after 5 s and pause on hover or focus (Radix).
 * They fade in over 200ms and out over 150ms (DESIGN.md section 10). A closing toast stays in
 * state, controlled with `open={false}`, so it stays mounted while `fade-out` plays. It is removed
 * when that animation ends, or after EXIT_FALLBACK_MS at the latest. Under reduced motion the
 * fade is near-instant (globals.css), so the toast goes at once.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const remove = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
    setItems((list) => list.filter((x) => x.id !== id));
  }, []);

  const close = useCallback(
    (id: number) => {
      setItems((list) => list.map((x) => (x.id === id ? { ...x, open: false } : x)));
      if (!timers.current.has(id)) {
        timers.current.set(
          id,
          setTimeout(() => remove(id), EXIT_FALLBACK_MS),
        );
      }
    },
    [remove],
  );

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((timer) => clearTimeout(timer));
  }, []);

  const push = useCallback((tone: ToastTone, message: string) => {
    setItems((list) => [...list, { id: Date.now() + Math.random(), tone, message, open: true }]);
  }, []);

  return (
    <ToastContext.Provider value={push}>
      <RadixToast.Provider duration={5000} swipeDirection="right" label="Notification">
        {children}
        {items.map((t) => (
          <RadixToast.Root
            key={t.id}
            open={t.open}
            type={t.tone === "error" ? "foreground" : "background"}
            className="data-[state=closed]:animate-[fade-out_150ms_ease-in_forwards] data-[state=open]:animate-[fade-in_200ms_ease-out]"
            onOpenChange={(open) => {
              if (!open) close(t.id);
            }}
            onAnimationEnd={(e) => {
              if (!t.open && e.animationName === "fade-out") remove(t.id);
            }}
          >
            <ToastCard tone={t.tone}>
              <RadixToast.Description>{t.message}</RadixToast.Description>
            </ToastCard>
          </RadixToast.Root>
        ))}
        <RadixToast.Viewport className="fixed right-0 bottom-0 z-50 flex w-full max-w-flow flex-col gap-2 p-4 outline-none" />
      </RadixToast.Provider>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}

const tones: Record<ToastTone, { rule: string; icon: typeof Check; word: string }> = {
  success: { rule: "border-l-success text-success", icon: Check, word: "Done" },
  error: { rule: "border-l-error text-error", icon: TriangleAlert, word: "Problem" },
};

/** The toast's look. Used inside live toasts and as a static preview on /styleguide. */
export function ToastCard({
  tone,
  children,
  onClose,
}: {
  tone: ToastTone;
  children: ReactNode;
  onClose?: () => void;
}) {
  const t = tones[tone];
  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-md border-l-3 bg-paper-raised py-3 pr-2 pl-4 shadow-2",
        t.rule,
      )}
    >
      <span className="flex h-6 items-center">
        <Icon icon={t.icon} label={t.word} />
      </span>
      <div className="flex-1 text-ink">{children}</div>
      {onClose ? (
        <button
          type="button"
          onClick={onClose}
          className="flex size-12 shrink-0 items-center justify-center rounded-md md:size-10 text-ink-muted hover:bg-paper-sunk"
        >
          <Icon icon={X} label="Dismiss" />
        </button>
      ) : null}
    </div>
  );
}
