"use client";

import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { BranchFilter } from "./branch-scope";

/** Tiêu đề trang Quản lý, kèm bộ lọc chi nhánh. */
export function PageHeader({
  crumbs = [],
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
    <header className="admin-heading flex flex-wrap items-end gap-x-4 gap-y-3">
      <div className="min-w-0 flex-[1_1_240px]">
        {crumbs.length ? (
          <div className="flex flex-wrap items-center gap-1 text-xs font-medium text-subtle">
            {crumbs.map((crumb, index) => (
              <span key={index} className="inline-flex items-center gap-1">
                {index > 0 && <ChevronRight aria-hidden size={14} />}
                {crumb}
              </span>
            ))}
          </div>
        ) : null}
        <h1 className="mt-1 text-2xl leading-tight font-semibold sm:text-[28px]">{title}</h1>
        {description ? <p className="mt-1 text-sm leading-5 text-subtle">{description}</p> : null}
      </div>
      {actions ? (
        <div className="admin-actions flex flex-wrap items-center gap-2">{actions}</div>
      ) : null}
      <BranchFilter />
    </header>
  );
}
