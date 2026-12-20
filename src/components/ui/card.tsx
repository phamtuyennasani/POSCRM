import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section
      className={cn("ui-card rounded-card border border-line bg-white shadow-lift", className)}
    >
      {children}
    </section>
  );
}

export function CardHeader({
  title,
  description,
  actions,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-start gap-3 px-5 pt-5", className)}>
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-semibold">{title}</h2>
        {description ? <p className="mt-1 text-[13px] text-subtle">{description}</p> : null}
      </div>
      {actions}
    </div>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "danger" | "brand";
}) {
  return (
    <div className="ui-stat rounded-card border border-line bg-white shadow-lift px-5 py-4">
      <div className="stat-label text-[13px] text-subtle">{label}</div>
      <div
        className={cn(
          "num mt-2 text-[28px] leading-tight font-semibold",
          tone === "danger" && "text-danger-700",
          tone === "brand" && "text-brand-700",
        )}
      >
        {value}
      </div>
      {hint ? <div className="stat-note mt-0.5 text-xs text-subtle">{hint}</div> : null}
    </div>
  );
}

export function Empty({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1 px-6 py-12 text-center">
      <div className="text-[15px] font-semibold text-ink-2">{title}</div>
      {children ? <div className="max-w-md text-[13px] text-subtle">{children}</div> : null}
    </div>
  );
}

export function Notice({
  tone = "gold",
  children,
  className,
}: {
  tone?: "gold" | "blue" | "red" | "green";
  children: ReactNode;
  className?: string;
}) {
  const t = {
    gold: "bg-gold-50 border-gold-100 text-gold-900",
    blue: "bg-info-50 border-[#c9d8f1] text-info-700",
    red: "bg-danger-50 border-danger-100 text-danger-700",
    green: "bg-brand-50 border-brand-200 text-brand-700",
  }[tone];
  return (
    <div
      className={cn("rounded-[12px] border px-4 py-3 text-[13px] leading-relaxed", t, className)}
    >
      {children}
    </div>
  );
}
