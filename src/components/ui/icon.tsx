import type { LucideIcon, LucideProps } from "lucide-react";

/**
 * The only way to render a Lucide icon: stroke 1.5, currentColor, 16px in the dashboard and
 * 20px on booking pages. Decorative unless a label is given. ESLint blocks direct lucide imports
 * elsewhere so the stroke can't drift.
 */
export type IconComponent = LucideIcon;

type IconProps = Omit<LucideProps, "ref" | "size" | "strokeWidth"> & {
  icon: IconComponent;
  size?: 12 | 16 | 20;
  label?: string;
};

export function Icon({ icon: Glyph, size = 16, label, ...props }: IconProps) {
  return (
    <Glyph
      size={size}
      strokeWidth={1.5}
      color="currentColor"
      focusable={false}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      {...props}
    />
  );
}
