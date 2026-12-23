"use client";

import type { ReactNode } from "react";
import { Download } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { useBranchUrl } from "@/lib/client/branch-scope";

/** Nút tải Excel của đúng phạm vi đang xem: một chi nhánh hoặc tất cả. */
export function ExportLink({
  href,
  className,
  children = "Xuất Excel",
}: {
  href: string;
  className?: string;
  children?: ReactNode;
}) {
  const scoped = useBranchUrl();
  return (
    <a href={scoped(href)} aria-label="Xuất Excel" className={buttonClass({ className })}>
      <Download size={16} aria-hidden /> {children}
    </a>
  );
}
