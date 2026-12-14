import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export type Tone = "green" | "gold" | "red" | "gray" | "blue" | "purple" | "amber" | "dark";

const tones: Record<Tone, string> = {
  green: "bg-brand-100 text-brand-700",
  gold: "bg-gold-50 text-gold-900 border border-gold-100",
  red: "bg-danger-50 text-danger-700",
  gray: "bg-sunk-2 text-muted",
  blue: "bg-info-50 text-info-700",
  purple: "bg-qr-50 text-qr-700",
  amber: "bg-warn-100 text-warn-900",
  dark: "bg-brand-950 text-white",
};

export function Badge({
  tone = "gray",
  children,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-[7px] px-2 py-0.5 text-xs font-semibold whitespace-nowrap",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Dot({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block h-[7px] w-[7px] shrink-0 rounded-full", className)}
    />
  );
}
