"use client";

import { chipClass } from "@/components/ui/tabs";
import { buttonClass } from "@/components/ui/button";
import { BranchIn, BranchName } from "@/components/admin/branch-scope";
import { Grid } from "@/components/admin/data-table";
import { useEffect, useState, type ReactNode } from "react";
import { ShiftDepositDetails } from "@/components/pos/shift-deposits";
import { Printer } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, Empty } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi, useBranchLink, useBranchScope } from "@/lib/client/branch-scope";
import { printed } from "@/lib/client/print-slip";
import type { PrintOutcome } from "@/modules/printing/document";
import {
  formatDateTime,
  formatMoney,
  formatShortDate,
  formatSigned,
  formatTime,
} from "@/lib/format";
import { cn } from "@/lib/cn";
import Link from "next/link";
import { CASH_KIND_LABEL, type ShiftView } from "@/modules/shifts/shared";
import { InvoiceBrowser, type InvoiceBrowserProps } from "@/components/reports/invoice-browser";

// Hóa đơn và ca: danh sách hóa đơn (1B.5.1); danh sách ca, xem lại số liệu lúc kết ca,
// in lại phiếu bàn giao (1B.4.5). Đang xem tất cả chi nhánh thì ca của mọi nơi nằm chung một bảng.

interface Row {
  id: string;
  branchId: string;
  code: string;
  name: string;
  businessDay: string;
  status: "OPEN" | "CLOSED";
  openedAt: string;
  openedBy: string;
  closedAt: string | null;
  closedBy: string | null;
  openingCash: number;
  expectedCash: number;
  countedCash: number | null;
  difference: number | null;
  receipts: number;
  revenue: number;
}

type Range = "today" | "7d" | "30d" | "all";
const RANGES: [Range, string][] = [
  ["today", "Hôm nay"],
  ["7d", "7 ngày"],
  ["30d", "30 ngày"],
  ["all", "Tất cả"],
];

/** Ngày bán hàng bắt đầu lọc (gần đúng theo lịch của máy; ca qua nửa đêm vẫn thuộc ngày hôm trước). */
function fromDay(r: Range): string | null {
  if (r === "all") return null;
  const d = new Date();
  d.setDate(d.getDate() - (r === "today" ? 1 : r === "7d" ? 7 : 30));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function ShiftsClient({
  own,
  initialTab,
  ...browser
}: InvoiceBrowserProps & { initialTab: "invoices" | "shifts" }) {
  const apiFetch = useBranchApi();
  const { all, options } = useBranchScope();
  const merged = all && options.length > 1;
  const [tab, setTab] = useState<"invoices" | "shifts">(initialTab);
  const [range, setRange] = useState<Range>("7d");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState<Row | null>(null);

  useEffect(() => {
    let alive = true;
    const from = fromDay(range);
    apiFetch<{ shifts: Row[] }>(`/api/shifts${from ? `?from=${from}` : ""}`)
      .then((r) => alive && setRows(r.shifts))
      .catch((e) => toast.error("Không tải được danh sách ca", errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [range, apiFetch]);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Bán hàng", "Hóa đơn và ca"]}
        title="Hóa đơn và ca"
        description={
          own
            ? "Hóa đơn và ca bạn mở hoặc kết. Xem chi tiết, in lại hóa đơn, phiếu bàn giao ca."
            : "Tra hóa đơn theo ngày thu đủ tiền và đối chiếu tiền mặt từng ca"
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: "invoices", label: "Hóa đơn" },
          { value: "shifts", label: "Ca làm việc" },
        ]}
      />
      {tab === "invoices" ? (
        <InvoiceBrowser own={own} {...browser} />
      ) : (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 px-5 pt-5">
            {RANGES.map(([r, label]) => (
              <button
                key={r}
                type="button"
                className={chipClass(range === r)}
                onClick={() => setRange(r)}
              >
                {label}
              </button>
            ))}
          </div>
          {rows === null ? (
            <Empty title="Đang tải…" />
          ) : rows.length === 0 ? (
            <Empty title="Chưa có ca nào">
              Thu ngân mở ca trên màn thu ngân trước khi thu tiền.
            </Empty>
          ) : (
            <div className="mt-3 min-w-0">
              <Grid
                labels={[
                  "Ca",
                  ...(merged ? ["Chi nhánh"] : []),
                  "Mở ca",
                  "Kết ca",
                  "Hóa đơn",
                  "Doanh thu",
                  "Tiền đầu ca",
                  "Tiền mặt lý thuyết",
                  "Đếm thực tế",
                  "Chênh lệch",
                  "",
                ]}
                numeric={[3, 4, 5, 6, 7, 8].map((i) => (merged ? i + 1 : i))}
              >
                {rows.map((r) => (
                  <tr
                    key={r.id}
                    className="cursor-pointer border-b border-line-soft last:border-0"
                    onClick={() => setOpen(r)}
                  >
                    <td>
                      <b>{r.name}</b>
                      <span className="block text-xs text-subtle">{r.code}</span>
                    </td>
                    {merged ? (
                      <td>
                        <BranchName id={r.branchId} />
                      </td>
                    ) : null}
                    <td>
                      {r.openedBy}
                      <span className="block text-xs text-subtle">
                        {formatShortDate(r.openedAt)} {formatTime(r.openedAt)}
                      </span>
                    </td>
                    <td>
                      {r.closedAt ? (
                        <>
                          {r.closedBy}
                          <span className="block text-xs text-subtle">
                            {formatShortDate(r.closedAt)} {formatTime(r.closedAt)}
                          </span>
                        </>
                      ) : (
                        <Badge tone="green">Đang mở</Badge>
                      )}
                    </td>
                    <td className="num text-right">{r.receipts}</td>
                    <td className="num text-right">{formatMoney(r.revenue)}</td>
                    <td className="num text-right">{formatMoney(r.openingCash)}</td>
                    <td className="num text-right">{formatMoney(r.expectedCash)}</td>
                    <td className="num text-right">
                      {r.countedCash == null ? "—" : formatMoney(r.countedCash)}
                    </td>
                    <td
                      className={cn(
                        "num text-right font-semibold",
                        r.difference ? "text-danger-700" : "text-ink-2",
                      )}
                    >
                      {r.difference == null ? "—" : formatSigned(r.difference)}
                    </td>
                    <td className="text-right">
                      <button
                        type="button"
                        className="row-name min-h-10 text-brand-700"
                        aria-label={"Xem ca " + r.code}
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpen(r);
                        }}
                      >
                        Xem
                      </button>
                    </td>
                  </tr>
                ))}
              </Grid>
            </div>
          )}
        </Card>
      )}
      {open ? (
        <BranchIn branch={open.branchId}>
          <ShiftDetail id={open.id} onClose={() => setOpen(null)} />
        </BranchIn>
      ) : null}
    </div>
  );
}

/** Mở trong khối chi nhánh của ca: xem, in lại, báo cáo ca đều theo nơi đó. */
function ShiftDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const apiFetch = useBranchApi();
  const link = useBranchLink();
  const { place } = useBranchScope();
  const [v, setV] = useState<ShiftView | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    apiFetch<{ shift: ShiftView }>(`/api/shifts/${id}`)
      .then((r) => alive && setV(r.shift))
      .catch((e) => toast.error("Không tải được ca", errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [id, apiFetch]);

  async function reprint() {
    setBusy(true);
    try {
      const r = await apiFetch<PrintOutcome>(`/api/shifts/${id}/print`, { method: "POST" });
      printed(r, "Đã gửi lệnh in lại phiếu bàn giao ca");
    } catch (e) {
      toast.error("Chưa in được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const s = v?.summary;
  const methods = s?.byMethod.filter((m) => m.kind !== "DEPOSIT") ?? [];
  return (
    <Dialog
      open
      onClose={onClose}
      size="xl"
      title={v ? `${v.name} · ${v.code}` : "Ca làm việc"}
      description={
        v
          ? `${place ? `${place} · ` : ""}${v.openedBy} mở ${formatDateTime(v.openedAt)}${
              v.closedAt ? ` · ${v.closedBy} kết ${formatDateTime(v.closedAt)}` : " · đang mở"
            }`
          : place
      }
      footer={
        <>
          <Button onClick={onClose}>Đóng</Button>
          <Link href={link(`/quan-ly/bao-cao?tab=ca&ca=${id}`)} className={buttonClass()}>
            Báo cáo ca · hàng hóa
          </Link>
          <Button variant="primary" loading={busy} disabled={!v} onClick={() => void reprint()}>
            <Printer size={16} />{" "}
            {v?.status === "OPEN" ? "In số liệu tới lúc này" : "In lại phiếu bàn giao"}
          </Button>
        </>
      }
    >
      {!v || !s ? (
        <p className="py-10 text-center text-subtle">Đang tải…</p>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          <section className="flex flex-col gap-2">
            <h3 className="text-[15px] font-bold">Tiền mặt trong két</h3>
            <div className="num flex flex-col gap-1.5 rounded-card bg-sunk px-4 py-3 text-sm">
              <Row label="Tiền đầu ca" value={formatMoney(s.openingCash)} />
              <Row label="+ Thu tiền mặt" value={formatMoney(s.cashSales)} />
              {s.cashVoids ? (
                <Row label="− Hủy khoản tiền mặt ca trước" value={`−${formatMoney(s.cashVoids)}`} />
              ) : null}
              {s.cashRefunds ? (
                <Row label="− Hoàn tiền mặt cho khách" value={`−${formatMoney(s.cashRefunds)}`} />
              ) : null}
              <Row label="+ Phiếu thu" value={formatMoney(s.cashIn)} />
              <Row label="− Phiếu chi" value={s.cashOut ? `−${formatMoney(s.cashOut)}` : "0"} />
              <div className="h-px bg-line-2" />
              <Row label={<b>Tiền mặt lý thuyết</b>} value={<b>{formatMoney(s.expectedCash)}</b>} />
              {v.countedCash != null ? (
                <>
                  <Row label="Tiền đếm được" value={formatMoney(v.countedCash)} />
                  <Row
                    label="Chênh lệch"
                    value={
                      <b className={v.difference ? "text-danger-700" : "text-brand-700"}>
                        {formatSigned(v.difference ?? 0)}
                      </b>
                    }
                  />
                </>
              ) : null}
            </div>
            {v.diffReason ? (
              <p className="text-[13px] text-ink-2">
                Lý do chênh lệch: <b>{v.diffReason}</b>
              </p>
            ) : null}
            {v.cashCount?.length ? (
              <p className="num text-[13px] text-subtle">
                Đếm: {v.cashCount.map((c) => `${c.qty} × ${formatMoney(c.value)}`).join(" · ")}
              </p>
            ) : null}
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="text-[15px] font-bold">
              {s.receipts} hóa đơn · doanh thu {formatMoney(s.revenue)}đ
            </h3>
            <div className="num flex flex-col gap-1.5 rounded-card border border-line px-4 py-3 text-sm">
              {methods.length ? (
                methods.map((m) => (
                  <Row
                    key={m.name}
                    label={`${m.name} · ${m.count} lần`}
                    value={formatMoney(m.amount)}
                  />
                ))
              ) : (
                <span className="text-subtle">
                  {s.byMethod.length
                    ? "Cọc được đối soát riêng bên dưới."
                    : "Chưa thu tiền bán hàng."}
                </span>
              )}
              {s.discount ? <Row label="Đã giảm giá" value={formatMoney(s.discount)} /> : null}
              {s.cancelledItems || s.cancelledOrders ? (
                <Row
                  label="Hủy trong ca"
                  value={`${s.cancelledItems} món · ${s.cancelledOrders} đơn`}
                />
              ) : null}
            </div>
            <ShiftDepositDetails deposits={s.deposits} />
            {v.cardCheck?.length ? (
              <>
                <h3 className="mt-1 text-[15px] font-bold">Đối chiếu thẻ theo máy POS</h3>
                <div className="num flex flex-col gap-1.5 text-sm">
                  {v.cardCheck.map((c) => (
                    <div key={c.terminal} className="flex justify-between gap-3">
                      <span>{c.terminal}</span>
                      <span>
                        {formatMoney(c.expected)} ·{" "}
                        {c.slip == null ? (
                          <span className="text-subtle">chưa nhập phiếu</span>
                        ) : c.slip === c.expected ? (
                          <span className="text-brand-700">khớp</span>
                        ) : (
                          <span className="text-danger-700">
                            phiếu {formatMoney(c.slip)}, lệch {formatSigned(c.slip - c.expected)}
                          </span>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            ) : null}
          </section>
          <section className="flex flex-col gap-2 md:col-span-2">
            <h3 className="text-[15px] font-bold">Phiếu thu, phiếu chi</h3>
            {s.vouchers.length ? (
              <table className="w-full text-sm">
                <tbody>
                  {s.vouchers.map((t) => (
                    <tr key={t.id} className="border-b border-line-soft last:border-0">
                      <td className="py-2 pr-3">
                        <Badge tone={t.kind === "OUT" ? "red" : "green"}>{t.code}</Badge>
                      </td>
                      <td className="py-2 pr-3">
                        {CASH_KIND_LABEL[t.kind]} · <b>{t.category}</b>
                        {t.person ? ` · ${t.person}` : ""}
                        {t.note ? (
                          <span className="block text-xs text-subtle">{t.note}</span>
                        ) : null}
                      </td>
                      <td className="py-2 pr-3 text-subtle">
                        {formatTime(t.at)} · {t.by}
                      </td>
                      <td
                        className={cn(
                          "num py-2 text-right font-semibold",
                          t.kind === "OUT" ? "text-danger-700" : "text-brand-700",
                        )}
                      >
                        {t.kind === "OUT" ? "−" : "+"}
                        {formatMoney(t.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-[13px] text-subtle">Ca này không có phiếu thu chi.</p>
            )}
          </section>
        </div>
      )}
    </Dialog>
  );
}

function Row({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
