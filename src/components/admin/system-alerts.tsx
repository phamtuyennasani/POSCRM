"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { ALL_BRANCHES } from "@/lib/branch-scope";
import { useApi } from "@/lib/client/use-api";
import { cn } from "@/lib/cn";
import type { SystemAlert } from "@/modules/system/alerts";

// Cảnh báo hệ thống ở đầu trang quản lý (1B.7.1): sao lưu lỗi, lâu chưa có bản mới,
// không thấy ổ cứng ngoài. Tự cập nhật khi hàng đợi đổi và mỗi 5 phút.
export function SystemAlerts() {
  const { data, reload } = useApi<{ alerts: SystemAlert[] }>(
    "/api/admin/alerts",
    ["queue.changed", "einvoice.changed"],
    ALL_BRANCHES,
  );
  useEffect(() => {
    const t = setInterval(reload, 5 * 60_000);
    return () => clearInterval(t);
  }, [reload]);
  if (!data?.alerts.length) return null;
  return (
    <div className="mb-5 flex flex-col gap-2 print:hidden" role="status">
      {data.alerts.map((a) => (
        <div
          key={a.key}
          className={cn(
            "flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm",
            a.level === "error"
              ? "border-danger-100 bg-danger-50 text-danger-700"
              : "border-gold-100 bg-gold-50 text-gold-900",
          )}
        >
          <AlertTriangle size={17} className="mt-0.5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">{a.text}</span>
          <Link href={a.href} className="shrink-0 font-semibold whitespace-nowrap underline">
            Xem
          </Link>
        </div>
      ))}
    </div>
  );
}
