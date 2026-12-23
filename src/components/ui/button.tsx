import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export type ButtonVariant =
  "primary" | "dark" | "outline" | "ghost" | "danger" | "danger-solid" | "gold" | "soft";
export type ButtonSize = "sm" | "md" | "lg" | "xl";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-brand-700 text-white hover:bg-brand-800 disabled:bg-line-2 disabled:text-faint",
  dark: "bg-brand-950 text-white hover:bg-brand-800 disabled:bg-line-2 disabled:text-faint",
  outline: "bg-white text-ink border border-line-2 hover:bg-sunk disabled:text-ghost",
  ghost: "bg-transparent text-ink hover:bg-sunk disabled:text-ghost",
  danger:
    "bg-white text-danger-700 border border-danger-100 hover:bg-danger-50 disabled:text-ghost",
  "danger-solid":
    "bg-danger-700 text-white hover:bg-danger-600 disabled:bg-line-2 disabled:text-subtle",
  gold: "bg-gold-50 text-gold-900 border border-gold-100 hover:bg-gold-100 disabled:text-ghost",
  soft: "bg-brand-50 text-brand-700 border border-brand-200 hover:bg-brand-100 disabled:text-ghost",
};

const sizes: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-[13px] rounded-ctl",
  md: "h-10 px-4 text-sm rounded-ctl",
  lg: "h-12 px-5 text-[15px] rounded-ctl",
  xl: "h-14 px-6 text-base rounded-xl",
};

const base =
  "inline-flex items-center justify-center gap-2 font-semibold whitespace-nowrap transition-[background-color,color,border-color,transform] select-none";

/** Liên kết trông như nút: dùng lớp này để cao, bo góc và cỡ chữ luôn bằng `Button`. */
export function buttonClass({
  variant = "outline",
  size = "md",
  className,
}: { variant?: ButtonVariant; size?: ButtonSize; className?: string } = {}) {
  return cn(base, variants[variant], sizes[size], className);
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "outline",
    size = "md",
    loading,
    className,
    children,
    disabled,
    type = "button",
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={buttonClass({
        variant,
        size,
        className: cn(
          "enabled:active:scale-[0.98] motion-reduce:enabled:active:scale-100 disabled:cursor-not-allowed",
          className,
        ),
      })}
      {...rest}
    >
      {loading ? <Spinner /> : null}
      {children}
    </button>
  );
});

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent",
        className,
      )}
    />
  );
}
