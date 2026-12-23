"use client";

import { Button } from "@/components/ui/button";

/** Chân bảng dài: đang hiện bao nhiêu dòng, bấm để hiện thêm. Hiện đủ rồi thì không có gì. */
export function MoreRows({
  shown,
  total,
  onMore,
}: {
  shown: number;
  total: number;
  onMore: () => void;
}) {
  if (total <= shown) return null;
  return (
    <div className="flex items-center justify-center gap-3 border-t border-line-soft px-5 py-3 text-[13px] text-subtle print:hidden">
      Đang hiện {shown} trong {total} dòng
      <Button onClick={onMore}>Xem thêm</Button>
    </div>
  );
}
