"use client";
import { useEffect, useRef, useState } from "react";
import { BellRing, ChevronRight } from "lucide-react";
import { P } from "@/modules/auth/permissions";
import { formatMoney } from "@/lib/format";
import { ring } from "@/lib/client/bell";
import { usePosPrefs } from "./prefs";
import { usePos } from "./pos-app";

export function requestedMethod(method: string) {
  return method === "CASH" ? "Tiền mặt" : method === "BANK" ? "Chuyển khoản" : "Thẻ";
}
export function usePaymentCalls() {
  const { floor, can } = usePos();
  if (!can(P.PAYMENT)) return [];
  return floor.orders
    .flatMap((o) =>
      o.paymentRequest
        ? [
            {
              ...o.paymentRequest,
              orderId: o.id,
              code: o.code,
              amount: o.amountDue,
              table: floor.tables.find((t) => t.id === o.tableIds[0])?.name ?? o.code,
            },
          ]
        : [],
    )
    .sort((a, b) => a.at.localeCompare(b.at));
}
type Call = ReturnType<typeof usePaymentCalls>[number];

function OpenCall({ call, close }: { call: Call; close?: () => void }) {
  const { selectOrder, setDialog, shift } = usePos();
  function open() {
    close?.();
    selectOrder(call.orderId, {
      toMenu: false,
      then: () => {
        if (!shift.open) {
          setDialog({ kind: "shift-open", then: "payment" });
          return;
        }
        setDialog({ kind: "payment", orderId: call.orderId });
      },
    });
  }
  return (
    <button
      type="button"
      onClick={open}
      className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1 rounded-ctl bg-brand-700 px-3 text-sm font-semibold text-white hover:bg-brand-800"
    >
      Mở thanh toán
      <ChevronRight size={15} />
    </button>
  );
}
function Details({ call }: { call: Call }) {
  return (
    <div className="min-w-0 text-sm">
      <strong className="block truncate text-red-800">
        {call.table} · {call.status === "PENDING" ? "Gọi thanh toán" : "Đã nhận"} · {call.code}
      </strong>
      <span className="text-xs text-ink-2">
        {requestedMethod(call.method)} · {formatMoney(call.amount)}
        {call.invoice ? " · Hóa đơn công ty" : ""}
      </span>
    </div>
  );
}
export function PaymentCallBanner() {
  const [later, defer] = useState<string[]>([]);
  const [prefs] = usePosPrefs();
  const calls = usePaymentCalls().filter((r) => r.status === "PENDING");
  const previous = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (prefs.noticeBell && previous.current && calls.some((r) => !previous.current?.has(r.id)))
      ring("one");
    previous.current = new Set(calls.map((r) => r.id));
  }, [calls, prefs.noticeBell]);
  const first = calls.find((c) => !later.includes(c.id));
  if (!first) return null;
  return (
    <div
      role="status"
      data-testid="payment-call-banner"
      className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-red-200 bg-red-50 px-4 py-2"
    >
      <BellRing size={19} className="text-red-700" />
      <div className="min-w-0 flex-1">
        <Details call={first} />
      </div>
      <button
        type="button"
        className="min-h-10 px-2 text-sm font-semibold text-ink-2 hover:underline"
        onClick={() => defer((ids) => [...ids, first.id])}
      >
        Để sau
      </button>
      <OpenCall call={first} />
    </div>
  );
}
export function PaymentCallList({ close }: { close: () => void }) {
  const calls = usePaymentCalls();
  if (!calls.length) return null;
  return (
    <div className="thin-scroll max-h-[36dvh] shrink-0 divide-y divide-red-100 overflow-y-auto border-b border-line bg-red-50">
      {calls.map((call) => (
        <div key={call.id} className="flex items-center justify-between gap-2 p-3">
          <Details call={call} />
          <OpenCall call={call} close={close} />
        </div>
      ))}
    </div>
  );
}
