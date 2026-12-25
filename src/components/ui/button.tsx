import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Icon, type IconComponent } from "./icon";
import { LoaderCircle } from "./icons";

export type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";
/** Forces a visual state, for /styleguide only. Real hover, pressed and focus come from CSS. */
export type PreviewState = "hover" | "pressed" | "focus";

const base =
  "inline-flex items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap " +
  "select-none idle-disabled:cursor-not-allowed aria-idle-disabled:cursor-not-allowed " +
  "data-[preview=focus]:focus-ring";

// DESIGN.md section 6: tap targets at least 44 x 44px on mobile. 48px there; small buttons
// drop to 40px from md up, where a pointer is likely.
const sizes = {
  md: "min-h-12 min-w-12 px-5 text-base",
  sm: "min-h-12 min-w-12 px-3 text-sm md:min-h-10 md:min-w-10",
} as const;

// Pressed is a darker fill plus a 1px drop, not an animation.
const variants: Record<ButtonVariant, string> = {
  primary:
    "bg-accent text-on-dark hover:bg-accent-deep data-[preview=hover]:bg-accent-deep " +
    "active:bg-accent-deep active:translate-y-px data-[preview=pressed]:bg-accent-deep " +
    "data-[preview=pressed]:translate-y-px " +
    "idle-disabled:bg-paper-sunk idle-disabled:text-ink-faint idle-disabled:translate-y-0",
  secondary:
    "border border-ink bg-paper-raised text-ink hover:bg-paper-sunk data-[preview=hover]:bg-paper-sunk " +
    "active:bg-rule active:translate-y-px data-[preview=pressed]:bg-rule data-[preview=pressed]:translate-y-px " +
    "idle-disabled:border-rule idle-disabled:bg-paper idle-disabled:text-ink-faint idle-disabled:translate-y-0",
  quiet:
    "px-1 text-accent underline-offset-4 hover:underline data-[preview=hover]:underline " +
    "active:text-accent-deep data-[preview=pressed]:text-accent-deep data-[preview=pressed]:underline " +
    "idle-disabled:text-ink-faint idle-disabled:no-underline",
  danger:
    "border border-error bg-paper-raised text-error hover:bg-error-wash data-[preview=hover]:bg-error-wash " +
    "active:bg-error active:text-on-dark data-[preview=pressed]:bg-error data-[preview=pressed]:text-on-dark " +
    "idle-disabled:border-rule idle-disabled:bg-paper idle-disabled:text-ink-faint",
};

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: keyof typeof sizes;
  icon?: IconComponent;
  /** Shows a loader in place of the icon. The label stays; the button is disabled and busy. */
  loading?: boolean;
  preview?: PreviewState;
  children: ReactNode;
};

export function buttonClasses(
  variant: ButtonVariant = "primary",
  size: keyof typeof sizes = "md",
  className?: string,
) {
  return cn(base, sizes[size], variants[variant], variant === "quiet" && "px-1", className);
}

export function Button({
  variant = "primary",
  size = "md",
  icon,
  loading = false,
  preview,
  disabled,
  className,
  children,
  type = "button",
  ...props
}: ButtonProps) {
  const glyph = loading ? LoaderCircle : icon;
  return (
    // Loading is disabled (no double submits) but keeps the variant's colors: the
    // `idle-disabled:` variant styles only buttons that are disabled and not busy.
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-preview={preview}
      className={buttonClasses(variant, size, cn(loading && "cursor-wait", className))}
      {...props}
    >
      {glyph ? (
        <Icon
          icon={glyph}
          size={size === "sm" ? 16 : 20}
          // One slow linear turn; still under reduced motion (globals.css).
          className={loading ? "animate-[spin_900ms_linear_infinite]" : undefined}
        />
      ) : null}
      <span>{children}</span>
      {loading ? <span className="sr-only">, working</span> : null}
    </button>
  );
}
