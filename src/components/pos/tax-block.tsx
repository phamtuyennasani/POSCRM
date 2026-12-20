"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/cn";
import { taxRateLabel } from "@/modules/orders/pricing";
import type { OrderView } from "./types";

// Khối thuế GTGT tách theo từng thuế suất (1B.2.8, KE-HOACH 5.3 bước 4): số liệu lấy thẳng từ
// hàm tính tiền nên khớp bản in. Giá đã gồm thuế: "đã gồm trong giá"; chưa gồm: dòng cộng thêm.
export function TaxBlock({
  totals,
  defaultOpen = false,
}: {
  totals: OrderView["totals"];
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  if (!totals.taxTotal) return null;
  const added = totals.taxAdded > 0;
  const rates = totals.taxBuckets
    .filter((b) => b.tax)
    .map((b) => taxRateLabel(b.rateBp))
    .join(", ");
  const base = totals.taxBuckets.reduce((s, b) => s + b.base, 0);
  return (
    <div className="mt-1 text-xs text-subtle" data-testid="khoi-thue">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="ml-auto flex min-h-8 items-center gap-1 text-right hover:text-ink"
      >
        {added ? "Thuế GTGT cộng thêm" : "Đã gồm thuế GTGT"} {formatMoney(totals.taxTotal)} ({rates}
        )
        <ChevronDown size={16} className={cn("transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <table className="num mt-1.5 w-full text-right">
          <thead>
            <tr className="text-xs font-medium">
              <th className="py-0.5 text-left">Thuế suất</th>
              <th className="py-0.5">Giá chưa thuế</th>
              <th className="py-0.5">Tiền thuế</th>
            </tr>
          </thead>
          <tbody>
            {totals.taxBuckets.map((b) => (
              <tr key={String(b.rateBp)} className="text-ink-2">
                <td className="py-0.5 text-left">{taxRateLabel(b.rateBp)}</td>
                <td className="py-0.5">{formatMoney(b.base)}</td>
                <td className="py-0.5">{formatMoney(b.tax)}</td>
              </tr>
            ))}
            {totals.taxBuckets.length > 1 ? (
              <tr className="border-t border-line-soft font-semibold text-ink-2">
                <td className="py-0.5 text-left">Cộng</td>
                <td className="py-0.5">{formatMoney(base)}</td>
                <td className="py-0.5">{formatMoney(totals.taxTotal)}</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}
