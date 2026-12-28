import type { ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-action hover:bg-action-hover text-action-ink border border-action font-semibold shadow-[var(--glow-accent-sm)]",
  secondary:
    "bg-surface-elevated hover:bg-surface-hover text-ink border border-line-strong hover:border-accent/60",
  ghost:
    "bg-transparent hover:bg-surface-hover text-ink-secondary hover:text-ink border border-transparent hover:border-hairline",
  danger:
    "bg-status-critical-wash hover:bg-status-critical/25 text-status-critical border border-status-critical/50 font-semibold",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "px-2.5 py-1 text-caption gap-1.5 min-h-7",
  md: "px-3.5 py-1.5 text-body-sm gap-2 min-h-8",
};

export function Button({
  variant = "secondary",
  size = "md",
  icon,
  type = "button",
  className = "",
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center rounded-md font-display transition-[background-color,border-color,color,box-shadow] duration-[var(--motion-fast)] ease-[var(--ease-hud)] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`.trim()}
      {...rest}
    >
      {icon && <span className="shrink-0 inline-flex items-center">{icon}</span>}
      {children}
    </button>
  );
}
