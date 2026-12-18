import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { percentText } from "@/modules/reports/ops-shared";

// Bảng số liệu dùng chung cho các báo cáo vận hành (2.10): tiêu đề, các dòng, dòng tổng.

export interface Column<T> {
  header: ReactNode;
  cell: (row: T) => ReactNode;
  total?: ReactNode;
  right?: boolean; // cột số: canh phải
  className?: string;
}

export function ReportTable<T>({
  rows,
  rowKey,
  columns,
  minWidth = 560,
  empty = "Chưa có số liệu trong kỳ.",
  rowClass,
  testId,
}: {
  rows: T[];
  rowKey: (row: T, index: number) => string;
  columns: Column<T>[];
  minWidth?: number;
  empty?: ReactNode;
  rowClass?: (row: T) => string | undefined | false;
  testId?: string;
}) {
  if (!rows.length) return <p className="px-5 py-6 text-[13px] text-subtle">{empty}</p>;
  const hasTotal = columns.some((c) => c.total !== undefined);
  const pad = (i: number) => cn("px-3", i === 0 && "pl-5", i === columns.length - 1 && "pr-5");
  return (
    <div className="thin-scroll overflow-x-auto">
      <table className="w-full text-sm" style={{ minWidth }} data-testid={testId}>
        <thead>
          <tr className="border-y border-line-soft bg-[#faf9f6] text-xs whitespace-nowrap text-subtle">
            {columns.map((c, i) => (
              <th
                key={i}
                className={cn("py-2.5 font-semibold", pad(i), c.right ? "text-right" : "text-left")}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, n) => (
            <tr
              key={rowKey(r, n)}
              className={cn("border-b border-line-soft last:border-0", rowClass?.(r))}
            >
              {columns.map((c, i) => (
                <td
                  key={i}
                  className={cn(
                    "py-2.5 align-top",
                    pad(i),
                    c.right && "num text-right",
                    c.className,
                  )}
                >
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {hasTotal ? (
          <tfoot>
            <tr className="border-t border-line bg-[#faf9f6] font-bold">
              {columns.map((c, i) => (
                <td key={i} className={cn("py-2.5", pad(i), c.right && "num text-right")}>
                  {c.total}
                </td>
              ))}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}

/** Tỷ trọng: thanh ngang kèm phần trăm, độ dài so với dòng lớn nhất. */
export function Share({ part, whole, max }: { part: number; whole: number; max: number }) {
  return (
    <span className="flex items-center justify-end gap-2">
      <span className="h-2 w-[72px] overflow-hidden rounded-full bg-sunk-2" aria-hidden>
        <span
          className="block h-full rounded-full bg-brand-600"
          style={{ width: `${part > 0 && max > 0 ? Math.max(2, (part / max) * 100) : 0}%` }}
        />
      </span>
      <span className="num w-12 text-right text-subtle">{percentText(part, whole)}</span>
    </span>
  );
}
