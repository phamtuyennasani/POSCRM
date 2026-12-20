"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/cn";

type SplitProps = {
  toolbar: ReactNode;
  list: ReactNode;
  detail: ReactNode;
  /** Trên màn hẹp chỉ mở chi tiết sau khi người dùng chọn một dòng. */
  selection?: string;
  listKey?: string;
  onBack: () => void;
  backLabel: string;
};

/** Giữ cả hai vùng cuộn trên DOM để quay lại đúng vị trí trong danh sách. */
export function DialogSplit({
  toolbar,
  list,
  detail,
  selection,
  listKey,
  onBack,
  backLabel,
}: SplitProps) {
  const rows = useRef<HTMLDivElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    pane.current?.scrollTo(0, 0);
    if (!selection) return;
    if (back.current?.getClientRects().length) {
      back.current.focus({ preventScroll: true });
    } else {
      rows.current
        ?.querySelector<HTMLElement>('[aria-pressed="true"]')
        ?.scrollIntoView({ block: "nearest" });
    }
  }, [selection]);

  function returnToList() {
    const current = rows.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    onBack();
    requestAnimationFrame(() => {
      if (!current?.isConnected) return;
      current.focus({ preventScroll: true });
      current.scrollIntoView({ block: "nearest" });
    });
  }

  return (
    <div className="grid h-[clamp(260px,calc(100dvh-152px),612px)] grid-rows-1 md:grid-cols-2">
      <div
        className={cn(
          "flex min-w-0 flex-col md:border-r md:border-line",
          selection && "max-md:hidden",
        )}
      >
        <div className="shrink-0 border-b border-line">{toolbar}</div>
        <div
          key={listKey}
          ref={rows}
          className="thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain"
        >
          {list}
        </div>
      </div>
      <div className={cn("flex min-w-0 flex-col", !selection && "max-md:hidden")}>
        <button
          type="button"
          ref={back}
          onClick={returnToList}
          className="flex min-h-12 shrink-0 items-center gap-1 border-b border-line-soft px-3 text-sm font-semibold text-brand-700 hover:bg-soft focus-visible:-outline-offset-2 md:hidden"
        >
          <ChevronLeft size={18} aria-hidden />
          {backLabel}
        </button>
        <div ref={pane} className="thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {detail}
        </div>
      </div>
    </div>
  );
}
