"use client";

import { DateInput } from "@/components/admin/date-input";
import { useRemoteReport } from "@/components/reports/remote";
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Download, FileText, Printer } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Empty, Notice } from "@/components/ui/card";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { ReportView } from "@/components/reports/report-view";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { printed } from "@/lib/client/print-slip";
import type { PrintOutcome } from "@/modules/printing/document";
import { cn } from "@/lib/cn";
import { formatDateTime, formatDayKey, formatTime } from "@/lib/format";
import { addDays, type SalesReport } from "@/modules/reports/shared";

// Báo cáo (1B.5.2, 1B.5.3): cuối ngày (quản lý, chủ quán) và theo ca. In ra máy in hóa đơn
// (khổ giấy cuộn), in A4 từ trình duyệt, xuất Excel.

type Tab = "day" | "shift";

interface ShiftRow {
  id: string;
  name: string;
  status: "OPEN" | "CLOSED";
  openedBy: string;
  openedAt: string;
  closedAt: string | null;
}

export function ReportsClient({
  canDay,
  today,
  initial,
}: {
  canDay: boolean;
  today: string;
  initial: { tab: Tab; day: string | null; shiftId: string | null };
}) {
  const remote = useRemoteReport();
  const [tab, setTab] = useState<Tab>(canDay ? initial.tab : "shift");
  const [day, setDay] = useState(initial.day ?? today);
  const [shiftId, setShiftId] = useState<string | null>(initial.shiftId);
  const [shifts, setShifts] = useState<ShiftRow[] | null>(null);
  const [data, setData] = useState<{ url: string; report: SalesReport | null } | null>(null);
  const [printing, setPrinting] = useState(false);

  // Ca trong 14 ngày gần nhất để chọn
  useEffect(() => {
    if (tab !== "shift") return;
    let alive = true;
    apiFetch<{ shifts: ShiftRow[] }>(
      remote ? "/api/reports/shifts" : `/api/shifts?from=${addDays(today, -13)}`,
    )
      .then((r) => {
        if (!alive) return;
        setShifts(r.shifts);
        setShiftId((id) => id ?? r.shifts[0]?.id ?? null);
      })
      .catch((e) => toast.error("Không tải được danh sách ca", errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [tab, today, remote]);

  const url =
    tab === "day"
      ? `/api/reports/day?day=${day}`
      : shiftId
        ? `/api/reports/shift/${shiftId}`
        : null;

  useEffect(() => {
    if (!url) return;
    let alive = true;
    apiFetch<{ report: SalesReport }>(url)
      .then((r) => alive && setData({ url, report: r.report }))
      .catch((e) => {
        if (alive) setData({ url, report: null });
        toast.error("Không tải được báo cáo", errorMessage(e));
      });
    return () => {
      alive = false;
    };
  }, [url]);
  const loading = !!url && data?.url !== url;
  const report = data && data.url === url ? data.report : null;

  async function printRoll() {
    if (!url) return;
    setPrinting(true);
    try {
      const r = await apiFetch<PrintOutcome>(
        tab === "day" ? "/api/reports/day" : `/api/reports/shift/${shiftId}`,
        { method: "POST", body: tab === "day" ? { day } : undefined },
      );
      printed(r, "Đã gửi lệnh in báo cáo");
    } catch (e) {
      toast.error("Chưa in được", errorMessage(e));
    } finally {
      setPrinting(false);
    }
  }

  const shown = report && (tab === "day" ? report.kind === "day" : report.kind === "shift");
  return (
    <div className="flex flex-col gap-5">
      <div className="print:hidden">
        <PageHeader
          crumbs={["Báo cáo"]}
          title="Báo cáo"
          description={
            canDay
              ? "Theo ngày bán hàng: hóa đơn tính vào ngày thu đủ tiền, cắt ngày theo giờ cài đặt."
              : "Bạn xem được báo cáo các ca mình mở hoặc kết. Báo cáo cả ngày do quản lý, chủ quán xem."
          }
          actions={
            url ? (
              <>
                {!remote && (
                  <Button variant="outline" loading={printing} onClick={() => void printRoll()}>
                    <Printer size={16} /> In khổ giấy cuộn
                  </Button>
                )}
                <Button variant="outline" onClick={() => window.print()} disabled={!shown}>
                  <FileText size={16} /> In A4
                </Button>
                <a
                  href={`${url}${url.includes("?") ? "&" : "?"}export=xlsx`}
                  className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-line-2 bg-white px-3.5 text-sm font-semibold hover:bg-sunk"
                >
                  <Download size={16} /> Xuất Excel
                </a>
              </>
            ) : null
          }
        />
      </div>
      <div className="print:hidden">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            ...(canDay ? [{ value: "day" as const, label: "Cuối ngày" }] : []),
            { value: "shift" as const, label: "Theo ca" },
          ]}
        />
      </div>

      {tab === "day" ? (
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Button
            variant="outline"
            aria-label="Ngày trước"
            onClick={() => setDay((d) => addDays(d, -1))}
          >
            <ChevronLeft size={16} />
          </Button>
          <DateInput
            value={day}
            max={today}
            onChange={(e) => e.target.value && setDay(e.target.value)}
            className="h-10 w-[170px]"
            aria-label="Ngày bán hàng"
          />
          <Button
            variant="outline"
            aria-label="Ngày sau"
            disabled={day >= today}
            onClick={() => setDay((d) => addDays(d, 1))}
          >
            <ChevronRight size={16} />
          </Button>
          {day !== today ? (
            <Button variant="ghost" onClick={() => setDay(today)}>
              Hôm nay
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-wrap gap-2 print:hidden">
          {shifts === null ? (
            <span className="text-sm text-subtle">Đang tải danh sách ca…</span>
          ) : shifts.length === 0 ? (
            <span className="text-sm text-subtle">Chưa có ca nào trong 14 ngày gần đây.</span>
          ) : (
            shifts.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setShiftId(s.id)}
                aria-pressed={shiftId === s.id}
                className={cn(
                  "flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-semibold whitespace-nowrap",
                  shiftId === s.id
                    ? "border-brand-950 bg-brand-950 text-white"
                    : "border-line-2 bg-white hover:bg-sunk",
                )}
              >
                {s.name} · {s.openedBy}
                <span className={shiftId === s.id ? "text-white/70" : "text-subtle"}>
                  {formatTime(s.openedAt)}–{s.closedAt ? formatTime(s.closedAt) : "đang mở"}
                </span>
              </button>
            ))
          )}
        </div>
      )}

      {shown ? (
        <>
          <div>
            <h2 className="text-[24px] font-bold tracking-[-0.02em]" data-testid="tieu-de-bao-cao">
              {report.kind === "shift" ? `Báo cáo ${report.title}` : report.title}
            </h2>
            <p className="text-[13px] text-subtle">
              {report.kind === "day" && report.day
                ? `Cắt ngày lúc ${report.cutoff} · hóa đơn thu đủ từ ${formatDateTime(report.from)} đến trước ${formatDateTime(report.to)}`
                : `Từ ${formatDateTime(report.from)}${report.shifts[0]?.closedAt ? ` đến ${formatDateTime(report.to)}` : " tới lúc xem"}`}
              {" · "}lập lúc {formatDateTime(report.generatedAt)}
            </p>
          </div>
          <ReportView r={report} />
        </>
      ) : loading ? (
        <Empty title="Đang tải báo cáo…" />
      ) : tab === "shift" && shifts?.length === 0 ? null : (
        <Notice tone="blue">
          {tab === "day"
            ? `Chưa tải được báo cáo ngày ${formatDayKey(day)}.`
            : "Chọn một ca để xem."}
        </Notice>
      )}
    </div>
  );
}
