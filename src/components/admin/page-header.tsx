import type { ReactNode } from "react";

export function PageHeader({
  crumbs,
  title,
  description,
  actions,
}: {
  crumbs?: string[];
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end gap-4">
      <div className="min-w-0 flex-1">
        {crumbs?.length ? (
          <div className="text-[13px] text-subtle">{crumbs.join("  /  ")}</div>
        ) : null}
        <h1 className="mt-1 text-[27px] leading-tight font-bold tracking-[-0.01em]">{title}</h1>
        {description ? <p className="mt-1 text-[15px] text-subtle">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
