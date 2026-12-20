import { CircleCheck } from "lucide-react";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export function ServeButton({ className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-ctl border border-brand-200 bg-brand-50 px-2.5 text-[13px] font-semibold whitespace-nowrap text-brand-800 hover:bg-brand-100 active:border-brand-700 disabled:opacity-60 pointer-coarse:min-h-11",
        className,
      )}
      {...rest}
    >
      <CircleCheck size={16} aria-hidden /> Đã mang ra
    </button>
  );
}
