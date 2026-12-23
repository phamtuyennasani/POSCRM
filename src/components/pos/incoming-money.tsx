"use client";

import { Landmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatMoney, formatTime } from "@/lib/format";
import type { CreditView } from "@/modules/guest/desk";
import { creditPlan } from "@/modules/payments/credit-labels";

/** Các khoản chuyển khoản đã về cho đơn đang thanh toán mà máy chưa tự ghi thu (5.6.8). */
export function IncomingMoney({
  credits,
  remaining,
  busy,
  onCollect,
  onLink,
}: {
  credits: CreditView[];
  remaining: number;
  busy: boolean;
  onCollect: (c: CreditView) => void;
  onLink: (c: CreditView) => void;
}) {
  if (!credits.length || remaining <= 0) return null;
  return (
    <div className="flex shrink-0 flex-col gap-2" role="status" data-testid="tien-da-ve">
      {credits.map((c) => {
        const plan = creditPlan(c.amount, remaining);
        return (
          <div
            key={c.id}
            className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[14px] border border-brand-200 bg-brand-50 px-3.5 py-3"
          >
            <Landmark size={20} className="shrink-0 text-brand-700" aria-hidden />
            <div className="min-w-0 flex-1 text-sm wrap-anywhere">
              <div className="font-bold text-brand-800">
                Tiền đã về <span className="num">{formatMoney(c.amount)}đ</span> lúc{" "}
                {formatTime(c.at)}
              </div>
              <div className="text-[13px] text-ink-2">
                {c.linkable
                  ? "Đơn đã có khoản chuyển khoản đúng số này."
                  : [plan.extra > 0 ? null : c.why && `${c.why}.`, plan.result]
                      .filter(Boolean)
                      .join(" ")}
              </div>
            </div>
            {c.linkable ? (
              <Button variant="primary" disabled={busy} onClick={() => onLink(c)}>
                Đúng khoản đã thu
              </Button>
            ) : (
              <Button
                variant="primary"
                disabled={busy}
                onClick={() => onCollect(c)}
                data-testid="ghi-thu-tien-ve"
              >
                Ghi thu {formatMoney(plan.collect)}đ
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}
