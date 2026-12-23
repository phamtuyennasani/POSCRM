"use client";

import { BranchIn, BranchPick, BranchSelect } from "@/components/admin/branch-scope";
import { ExportLink } from "@/components/admin/export-link";
import { Chip } from "@/components/crm/common";
import { DateInput } from "@/components/admin/date-input";
import { replaceQuery } from "@/components/reports/period-bar";
import { useRemoteReport } from "@/components/reports/remote";
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, FileText, Printer } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Empty, Notice } from "@/components/ui/card";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { ReportView } from "@/components/reports/report-view";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi, useBranchScope } from "@/lib/client/branch-scope";
import { printed } from "@/lib/client/print-slip";
import type { PrintOutcome } from "@/modules/printing/document";
import { formatDateTime, formatDayKey, formatTime } from "@/lib/format";
import { addDays, type SalesReport } from "@/modules/reports/shared";

// Báo cáo (1B.5.2, 1B.5.3): cuối ngày (quản lý, chủ quán) và theo ca. In ra máy in hóa đơn
// (khổ giấy cuộn), in A4 từ trình duyệt, xuất Excel. Xem tất cả chi nhánh thì báo cáo cuối ngày là số các nơi
// cộng lại; báo cáo ca luôn là một ca của một chi nhánh nên phải chọn chi nhánh trước, mở ra là chi nhánh chính.

type Tab = "day" | "shift";

/** Ca đang chọn. Có `branchId` khi trang đang xem gộp nhiều chi nhánh. */
interface Picked {
  id: string;
  branchId?: string;
}

interface ShiftRow extends Picked {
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
  initial: { tab: Tab; day: string | null; shift: Picked | null };
}) {
  const remote = useRemoteReport();
  const api = useBranchApi();
  const { all, options, nameOf } = useBranchScope();
  const merged = all && options.length > 1;
  const [tab, setTab] = useState<Tab>(canDay ? initial.tab : "shift");
  const [day, setDay] = useState(initial.day ?? today);
  const [shift, setShift] = useState<Picked | null>(initial.shift);
  // Chi nhánh đang xem ca, khi trang xem gộp
  const [place, setPlace] = useState(initial.shift?.branchId ?? options[0]?.id);
  const [shifts, setShifts] = useState<ShiftRow[] | null>(null);
  const [data, setData] = useState<{ url: string; report: SalesReport | null } | null>(null);
  const [printing, setPrinting] = useState(false);

  // Ngày, ca đang xem ghi lên địa chỉ trang để đổi bộ lọc chi nhánh xong vẫn đúng chỗ đang xem
  function showTab(next: Tab) {
    setTab(next);
    replaceQuery(next === "shift" ? { tab: "ca", ca: shift?.id ?? null } : { tab: null, ca: null });
  }
  function showDay(next: string) {
    setDay(next);
    replaceQuery({ ngay: next === today ? null : next });
  }
  function showShift({ id, branchId }: Picked) {
    setShift({ id, branchId });
    replaceQuery({ tab: "ca", ca: id });
  }
  function showPlace(id: string) {
    setPlace(id);
    setShifts(null);
    setShift(null);
    replaceQuery({ ca: null });
  }

  // Ca trong 14 ngày gần nhất để chọn
  useEffect(() => {
    if (tab !== "shift") return;
    let alive = true;
    const branchId = merged ? place : undefined;
    api<{ shifts: ShiftRow[] }>("/api/reports/shifts", { branch: branchId })
      .then((r) => {
        if (!alive) return;
        setShifts(r.shifts.map((s) => ({ ...s, branchId })));
        const [first] = r.shifts;
        setShift((s) => s ?? (first ? { id: first.id, branchId } : null));
      })
      .catch((e) => toast.error("Không tải được danh sách ca", errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [tab, api, merged, place]);

  const url =
    tab === "day" ? `/api/reports/day?day=${day}` : shift ? `/api/reports/shift/${shift.id}` : null;
  // Báo cáo ca gửi tới chi nhánh của ca; báo cáo ngày theo phạm vi trang đang xem
  const at = tab === "shift" ? shift?.branchId : undefined;

  useEffect(() => {
    if (!url) return;
    let alive = true;
    api<{ report: SalesReport }>(url, { branch: at })
      .then((r) => alive && setData({ url, report: r.report }))
      .catch((e) => {
        if (alive) setData({ url, report: null });
        toast.error("Không tải được báo cáo", errorMessage(e));
      });
    return () => {
      alive = false;
    };
  }, [api, url, at]);
  const loading = !!url && data?.url !== url;
  const report = data && data.url === url ? data.report : null;

  /** In ở máy in của một chi nhánh: báo cáo ca in tại nơi có ca đó, báo cáo ngày in tại nơi được chọn. */
  async function printRoll(branch?: string) {
    if (!url) return;
    setPrinting(true);
    try {
      const r = await api<PrintOutcome>(tab === "day" ? "/api/reports/day" : url, {
        method: "POST",
        body: tab === "day" ? { day } : undefined,
        branch,
      });
      printed(r, "Đã gửi lệnh in báo cáo");
    } catch (e) {
      toast.error("Chưa in được", errorMessage(e));
    } finally {
      setPrinting(false);
    }
  }

  const shown = report && (tab === "day" ? report.kind === "day" : report.kind === "shift");
  const where = !merged
    ? ""
    : tab === "day"
      ? `${options.length} chi nhánh cộng lại`
      : at
        ? nameOf(at)
        : "";
  const exportLink = url ? (
    <ExportLink href={`${url}${url.includes("?") ? "&" : "?"}export=xlsx`} />
  ) : null;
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
                {remote ? null : tab === "day" ? (
                  <BranchPick
                    variant="outline"
                    loading={printing}
                    ask="In báo cáo ngày của chi nhánh nào?"
                    onPick={(branch) => void printRoll(branch)}
                  >
                    <Printer size={16} /> In khổ giấy cuộn
                  </BranchPick>
                ) : (
                  <Button variant="outline" loading={printing} onClick={() => void printRoll(at)}>
                    <Printer size={16} /> In khổ giấy cuộn
                  </Button>
                )}
                <Button variant="outline" onClick={() => window.print()} disabled={!shown}>
                  <FileText size={16} /> In A4
                </Button>
                {at ? <BranchIn branch={at}>{exportLink}</BranchIn> : exportLink}
              </>
            ) : null
          }
        />
      </div>
      <div className="print:hidden">
        <Tabs
          value={tab}
          onChange={showTab}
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
            onClick={() => showDay(addDays(day, -1))}
          >
            <ChevronLeft size={16} />
          </Button>
          <DateInput
            required
            value={day}
            max={today}
            onChange={(v) => v && showDay(v)}
            className="h-10 w-[170px]"
            aria-label="Ngày bán hàng"
          />
          <Button
            variant="outline"
            aria-label="Ngày sau"
            disabled={day >= today}
            onClick={() => showDay(addDays(day, 1))}
          >
            <ChevronRight size={16} />
          </Button>
          {day !== today ? (
            <Button variant="ghost" onClick={() => showDay(today)}>
              Hôm nay
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {merged ? (
            <>
              <span className="text-sm font-semibold">Ca của</span>
              <BranchSelect items={options} value={place ?? ""} onPick={showPlace} />
              <span className="basis-full" />
            </>
          ) : null}
          {shifts === null ? (
            <span className="text-sm text-subtle">Đang tải danh sách ca…</span>
          ) : shifts.length === 0 ? (
            <span className="text-sm text-subtle">Chưa có ca nào trong 14 ngày gần đây.</span>
          ) : (
            shifts.map((s) => (
              <Chip key={s.id} active={shift?.id === s.id} onClick={() => showShift(s)}>
                {s.name} · {s.openedBy}
                <span className="text-subtle">
                  {formatTime(s.openedAt)}–{s.closedAt ? formatTime(s.closedAt) : "đang mở"}
                </span>
              </Chip>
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
              {where ? `${where} · ` : ""}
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
