import { Children, cloneElement, isValidElement, type ReactNode } from "react";
import { cn } from "@/lib/cn";

interface CellProps {
  "data-label"?: string;
  "data-number"?: boolean;
}

type Props = {
  labels: string[];
  children: ReactNode;
  /** Vị trí các cột số, tính từ 0 trong mảng labels. */
  numeric?: number[];
  /** Lịch tuần cần giữ các cột cạnh nhau cả khi màn hình hẹp. */
  matrix?: boolean;
  /** Giữ thao tác đối soát trên màn hình ngay cả khi cuộn ngang. */
  pinActions?: boolean;
};

export function Grid({
  labels,
  children,
  numeric = [],
  matrix = false,
  pinActions = false,
}: Props) {
  return (
    <div className="admin-table-wrap thin-scroll min-w-0 overflow-x-auto">
      <table
        className={cn(
          "admin-table w-full text-left text-sm",
          matrix ? "admin-matrix" : "admin-records",
          pinActions && "admin-pinned",
        )}
      >
        <thead>
          <tr>
            {labels.map((label, i) => (
              <th key={i} scope="col" data-number={numeric.includes(i) || undefined}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {matrix
            ? children
            : Children.map(children, (row) => {
                if (!isValidElement<{ children: ReactNode }>(row) || row.type !== "tr") return row;
                // Bỏ ô điều kiện không hiển thị trước khi đối chiếu với tiêu đề cột.
                const cells = Children.toArray(row.props.children);
                return cloneElement(
                  row,
                  {},
                  cells.map((cell, i) =>
                    isValidElement<CellProps>(cell) && cell.type === "td"
                      ? cloneElement(cell, {
                          "data-label": labels[i],
                          "data-number": numeric.includes(i) || undefined,
                        })
                      : cell,
                  ),
                );
              })}
        </tbody>
      </table>
    </div>
  );
}
