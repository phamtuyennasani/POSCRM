import { cn } from "@/lib/cn";

export function LogoMark({ dark, size = 34 }: { dark?: boolean; size?: number }) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-[10px]",
        dark ? "bg-brand-950" : "bg-gold-500",
      )}
      style={{ width: size, height: size }}
    >
      <svg
        width={size * 0.47}
        height={size * 0.47}
        viewBox="0 0 24 24"
        fill={dark ? "#D4B06A" : "#0C3B2D"}
        aria-hidden
      >
        <path d="M12 2 21 12 12 22 3 12Z" />
      </svg>
    </span>
  );
}
