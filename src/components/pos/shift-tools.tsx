"use client";
import { useState } from "react";
import {
  CalendarDays,
  ChartColumn,
  MonitorSmartphone,
  RefreshCw,
  ReceiptText,
  Search,
} from "lucide-react";
import { DeviceApprovals } from "@/components/auth/device-list";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Empty } from "@/components/ui/card";
import { Input } from "@/components/ui/field";
import { RefundDialog } from "@/components/refunds/refund-dialog";
import { ReportView } from "@/components/reports/report-view";
import type { SalesReport } from "@/modules/reports/shared";
import { P } from "@/modules/auth/permissions";
import { formatMoney, formatTime, formatDayKey } from "@/lib/format";
import { businessDay } from "@/lib/business-day";
import { cn } from "@/lib/cn";
import { usePos } from "./pos-app";
import { useDeskData } from "./use-desk-data";
import { WorkSchedule } from "./work-schedule";

const sections = [
  { key: "report", label: "Báo cáo ca", icon: ChartColumn },
  { key: "refund", label: "Hoàn tiền", icon: ReceiptText },
  { key: "schedule", label: "Lịch làm việc", icon: CalendarDays },
  { key: "devices", label: "Duyệt máy", icon: MonitorSmartphone },
] as const;
type SectionKey = (typeof sections)[number]["key"];

export default function ShiftTools({
  close,
  devicesFirst,
}: {
  close: () => void;
  devicesFirst?: boolean;
}) {
  const { can, shift, setDialog, reloadShift, setup } = usePos();
  const [tab, choose] = useState<SectionKey>(
    devicesFirst ? "devices" : can(P.PAYMENT) ? "report" : "schedule",
  );
  const visible = (key: SectionKey) =>
    key === "refund"
      ? can(P.REFUND)
      : key === "report"
        ? can(P.PAYMENT)
        : key !== "devices" || setup.deviceApproval;
  const [revision, bump] = useState(0);
  const refresh = () => {
    bump((v) => v + 1);
    void reloadShift();
  };
  const current = shift.open;
  function changeShift() {
    close();
    setDialog(current ? { kind: "shift-close" } : { kind: "shift-open" });
  }
  return (
    <Dialog
      open
      onClose={close}
      title="Điều hành ca"
      size="full"
      description={
        current
          ? current.name + " · " + current.openedBy + " mở lúc " + formatTime(current.openedAt)
          : "Chưa mở ca bán hàng"
      }
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="grid w-full auto-cols-fr grid-flow-col gap-1 rounded-xl bg-sunk p-1 lg:w-auto">
          {sections.map(
            ({ key, label, icon: Icon }) =>
              visible(key) && (
                <button
                  type="button"
                  key={key}
                  aria-pressed={key === tab}
                  onClick={() => choose(key)}
                  className={cn(
                    "inline-flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-lg px-1 text-[13px] leading-4 font-semibold sm:px-3 sm:text-sm",
                    key === tab
                      ? "bg-white text-brand-800 shadow-sm"
                      : "text-muted hover:bg-white/70",
                  )}
                >
                  <Icon className="hidden sm:inline" size={16} />
                  {label}
                </button>
              ),
          )}
        </div>
        <div className="flex w-full justify-between gap-2 lg:w-auto [&_button]:h-11">
          <Button onClick={refresh} variant="ghost">
            <RefreshCw size={15} />
            Làm mới
          </Button>
          {can(P.PAYMENT) && (
            <Button variant={current ? "outline" : "primary"} onClick={changeShift}>
              {current ? "Kết ca" : "Mở ca"}
            </Button>
          )}
        </div>
      </div>
      {tab === "devices" ? (
        <DeviceApprovals />
      ) : tab === "schedule" ? (
        <WorkSchedule revision={revision} refresh={refresh} />
      ) : !current ? (
        <Empty title="Chưa mở ca bán hàng">Mở ca để xem doanh thu và hoàn tiền cho khách.</Empty>
      ) : tab === "report" ? (
        <CurrentReport key={current.id} revision={revision} />
      ) : (
        <RefundOrders key={current.id} revision={revision} refresh={refresh} />
      )}
    </Dialog>
  );
}
function CurrentReport({ revision }: { revision: number }) {
  const result = useDeskData<{ report: SalesReport | null }>("/api/pos/shift-report", revision);
  if (!result) return <p role="status">Đang tải báo cáo ca…</p>;
  if (result.error) return <p role="alert">{result.error}</p>;
  return result.data?.report ? (
    <ReportView r={result.data.report} />
  ) : (
    <Empty title="Ca đã kết thúc">Bấm Làm mới để cập nhật ca.</Empty>
  );
}

interface Ticket {
  id: string;
  code: string;
  table: string;
  total: number;
  refunded: number;
  completedAt: string;
}
function RefundOrders({ revision, refresh }: { revision: number; refresh: () => void }) {
  const [code, select] = useState("");
  const [order, setOrder] = useState("");
  const result = useDeskData<{ orders: Ticket[] }>(
    "/api/pos/refund-orders?code=" + encodeURIComponent(code),
    revision,
  );
  return (
    <div className="space-y-4">
      <form
        className="grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap"
        onSubmit={(e) => {
          e.preventDefault();
          select(String(new FormData(e.currentTarget).get("code") ?? "").trim());
        }}
        onReset={() => select("")}
      >
        <Input
          name="code"
          className="col-span-full flex-1 sm:max-w-sm"
          placeholder="Nhập đúng mã hóa đơn"
          aria-label="Mã hóa đơn"
          maxLength={80}
        />
        <Button type="submit" variant="primary" className={cn("px-2", !code && "col-span-full")}>
          <Search size={16} /> Tìm hóa đơn
        </Button>
        {code && (
          <Button className="px-2" type="reset">
            Về ca hiện tại
          </Button>
        )}
      </form>
      <p className="text-sm text-muted">
        {code
          ? "Kết quả theo mã " + code
          : "Hóa đơn đã thanh toán trong ca. Nếu khác ca, nhập mã trên phiếu để tìm."}
      </p>
      {!result ? (
        <p role="status">Đang tải hóa đơn…</p>
      ) : result.error ? (
        <p role="alert">{result.error}</p>
      ) : !result.data?.orders.length ? (
        <Empty title={code ? "Không tìm thấy hóa đơn" : "Chưa có hóa đơn đã thanh toán"} />
      ) : (
        <ul className="divide-y divide-line">
          {result.data.orders.map((t) => (
            <li
              key={t.id}
              className="grid grid-cols-[1fr_auto] items-center gap-3 py-3 sm:grid-cols-[1fr_auto_124px] sm:gap-5"
            >
              <div className="min-w-0">
                <strong>{t.code}</strong>
                <p className="text-sm text-muted">
                  {t.table ? t.table + " · " : ""}
                  {formatTime(t.completedAt)} ·{" "}
                  {formatDayKey(businessDay(new Date(t.completedAt), "00:00"))}
                </p>
              </div>
              <div className="num text-right">
                <b>{formatMoney(t.total)}đ</b>
                {t.refunded > 0 && (
                  <p className="text-xs text-muted">Đã hoàn {formatMoney(t.refunded)}đ</p>
                )}
              </div>
              <Button
                className="max-sm:col-span-full"
                disabled={t.refunded >= t.total}
                onClick={() => setOrder(t.id)}
              >
                {t.refunded >= t.total ? "Đã hoàn đủ" : "Hoàn tiền"}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {order && <RefundDialog orderId={order} onDone={refresh} onClose={() => setOrder("")} />}
    </div>
  );
}
