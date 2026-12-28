import type { HTMLAttributes, ReactNode } from "react";

export type CardVariant = "elevated" | "inset" | "interactive";

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: CardVariant;
  hudFrame?: boolean;
  padded?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<CardVariant, string> = {
  elevated: "relic-kpi rounded-lg",
  inset: "relic-inset rounded-md",
  interactive:
    "relic-kpi rounded-lg cursor-pointer transition-[border-color,box-shadow,background-color] duration-[var(--motion-fast)] ease-[var(--ease-hud)] hover:border-accent/60 focus-within:border-focus-ring",
};

export function Card({
  variant = "elevated",
  hudFrame = false,
  padded = true,
  className = "",
  children,
  ...rest
}: CardProps) {
  return (
    <div
      className={`${VARIANT_CLASSES[variant]} ${hudFrame ? "relic-hud-frame" : ""} ${padded ? "p-[var(--space-card-pad)]" : ""} ${className}`.trim()}
      {...rest}
    >
      {children}
    </div>
  );
}
