"use client";

import { Children, cloneElement, isValidElement, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { MoreRows } from "./more-rows";

/** Danh sách dài hơn số này thì hiện dần, để xem gộp trăm chi nhánh trang vẫn mở nhanh. */
const PAGE = 100;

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
  /** Số dòng hiện mỗi lần. */
  page?: number;
};

export function Grid({
  labels,
  children,
  numeric = [],
  matrix = false,
  pinActions = false,
  page = PAGE,
}: Props) {
  const [shown, setShown] = useState(page);
  const all = Children.toArray(children);
  const rows = matrix ? children : all.slice(0, shown);
  return (
    <>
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
              : Children.map(rows, (row) => {
                  if (!isValidElement<{ children: ReactNode }>(row) || row.type !== "tr")
                    return row;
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
      {matrix ? null : (
        <MoreRows shown={shown} total={all.length} onMore={() => setShown(shown + page)} />
      )}
    </>
  );
}
