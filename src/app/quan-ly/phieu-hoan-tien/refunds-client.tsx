"use client";

import { BranchIn, BranchName } from "@/components/admin/branch-scope";
import { ExportLink } from "@/components/admin/export-link";
import { Chip, Find } from "@/components/crm/common";
import { buttonClass } from "@/components/ui/button";
import { DateInput } from "@/components/admin/date-input";
import { Grid } from "@/components/admin/data-table";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Printer } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, Empty, Notice, Stat } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi, useBranchLink, useBranchScope } from "@/lib/client/branch-scope";
import { printed } from "@/lib/client/print-slip";
import { useApi } from "@/lib/client/use-api";
import type { PrintOutcome } from "@/modules/printing/document";
import {
  formatDateTime,
  formatDayKey,
  formatMoney,
  formatShortDate,
  formatTime,
} from "@/lib/format";
import { addDays } from "@/modules/reports/shared";
import { EINVOICE_STATE_TONE, type RefundList, type RefundRow } from "@/modules/refunds/shared";

// Danh sách phiếu hoàn tiền (2.2.5, KE-HOACH 5.4 "Quy tắc hoàn tiền"). Đang xem tất cả chi nhánh thì phiếu của
// mọi nơi nằm chung một bảng, số tổng là cộng các nơi; in lại một phiếu là in ở chi nhánh lập phiếu đó.

type Preset = "month" | "today" | "7d" | "custom";

export function RefundsClient({
  own,
  reprintAt,
}: {
  own: boolean;
  /** Các chi nhánh người xem được in lại phiếu hoàn */
  reprintAt: string[];
}) {
  const apiFetch = useBranchApi();
  const link = useBranchLink();
  const { all, options } = useBranchScope();
  const merged = all && options.length > 1;
  const [preset, setPreset] = useState<Preset>("month");
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [approver, setApprover] = useState("");
  const [selected, setSelected] = useState<RefundRow | null>(null);

  const params = useMemo(() => {
    const p = new URLSearchParams();
    if (range) {
      p.set("from", range.from);
      p.set("to", range.to);
    }
    if (query) p.set("q", query);
    if (approver) p.set("approver", approver);
    return p;
  }, [range, query, approver]);
  const { data, error, setData } = useApi<RefundList>(`/api/refunds?${params}`, [
    "refund.changed",
    "einvoice.changed",
  ]);
  useEffect(() => {
    if (error) toast.error("Không tải được phiếu hoàn", error);
  }, [error]);
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  async function loadMore() {
    if (!data) return;
    const p = new URLSearchParams(params);
    p.set("offset", String(data.rows.length));
    try {
      const r = await apiFetch<RefundList>(`/api/refunds?${p}`);
      // Vừa đổi bộ lọc hoặc danh sách vừa tải lại thì bỏ phần này
      setData((d) => (d === data ? { ...d, rows: [...d.rows, ...r.rows] } : d));
    } catch (e) {
      toast.error("Không tải thêm được", errorMessage(e));
    }
  }
  // Chưa chọn kỳ thì máy chủ lấy tháng này; kỳ đang xem lấy theo kết quả trả về
  const shown = range ?? (data ? { from: data.from, to: data.to } : null);

  function pick(p: Preset) {
    setPreset(p);
    const today = data?.today;
    if (!today || p === "custom") return;
    if (p === "month") setRange({ from: `${today.slice(0, 8)}01`, to: today });
    if (p === "today") setRange({ from: today, to: today });
    if (p === "7d") setRange({ from: addDays(today, -6), to: today });
  }

  const label =
    preset === "month"
      ? "tháng này"
      : preset === "today"
        ? "hôm nay"
        : preset === "7d"
          ? "7 ngày"
          : "trong kỳ";
  const stats = data?.stats;
  const multiDay = !!shown && shown.from !== shown.to;
  const exportHref = `/api/refunds?${new URLSearchParams([...params, ["export", "xlsx"]])}`;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Bán hàng", "Phiếu hoàn tiền"]}
        title="Phiếu hoàn tiền"
        description={
          own
            ? "Phiếu hoàn bạn lập. Hoàn theo hóa đơn: toàn bộ hoặc một số món, kèm khoản thu khác."
            : "Hoàn theo hóa đơn: toàn bộ hoặc một số món, kèm khoản thu khác. Cần quyền quản lý, bắt buộc lý do."
        }
        actions={
          <Link href={link("/quan-ly/hoa-don")} className={buttonClass()}>
            Lập phiếu ở Hóa đơn và ca
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat
          label={`Hoàn tiền ${label}`}
          value={stats ? `${formatMoney(stats.amount)}đ` : "—"}
          hint={stats ? `${stats.count} phiếu` : undefined}
          tone={stats?.amount ? "danger" : undefined}
        />
        <Stat
          label="Tỷ lệ trên doanh thu"
          value={
            stats
              ? stats.rateBp == null
                ? "—"
                : `${(stats.rateBp / 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`
              : "—"
          }
          hint={stats ? `Doanh thu ${label} ${formatMoney(stats.revenue)}đ` : undefined}
        />
        <Stat
          label="Chờ xử lý hóa đơn điện tử"
          value={stats?.einvoicePending ?? "—"}
          hint={
            stats?.einvoicePending ? (
              <Link
                href={link("/quan-ly/hoa-don-dien-tu")}
                className="font-semibold text-brand-700"
              >
                Xem ở Hóa đơn điện tử
              </Link>
            ) : undefined
          }
        />
      </div>

      <Card className="min-w-0 overflow-hidden">
        <div className="flex flex-col gap-3 px-5 pt-5">
          <div className="admin-filters">
            <Find q={q} set={setQ} hint="Mã phiếu, hóa đơn" label="Tìm phiếu hoàn" />
            {(
              [
                ["month", "Tháng này"],
                ["today", "Hôm nay"],
                ["7d", "7 ngày"],
                ["custom", "Chọn ngày"],
              ] as const
            ).map(([p, text]) => (
              <Chip key={p} active={preset === p} onClick={() => pick(p)}>
                {text}
              </Chip>
            ))}
            {!own && data?.approvers.length ? (
              <Select
                value={approver}
                onChange={(e) => setApprover(e.target.value)}
                className="h-10 w-auto min-w-[160px]"
                aria-label="Lọc theo người duyệt"
              >
                <option value="">Mọi người duyệt</option>
                {data.approvers.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            ) : null}
            <ExportLink href={exportHref} className="ml-auto" />
          </div>
          {preset === "custom" && shown ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-subtle">Ngày bán hàng từ</span>
              <DateInput
                required
                value={shown.from}
                max={data?.today}
                onChange={(v) => v && setRange({ ...shown, from: v })}
                className="h-10 w-[160px]"
                aria-label="Từ ngày"
              />
              <span className="text-subtle">đến</span>
              <DateInput
                required
                value={shown.to}
                max={data?.today}
                onChange={(v) => v && setRange({ ...shown, to: v })}
                className="h-10 w-[160px]"
                aria-label="Đến ngày"
              />
            </div>
          ) : null}
          {shown ? (
            <p className="text-[13px] text-subtle">
              {shown.from === shown.to
                ? `Ngày bán hàng ${formatDayKey(shown.from)}`
                : `${formatDayKey(shown.from)} – ${formatDayKey(shown.to)}`}
            </p>
          ) : null}
        </div>
        {!data ? (
          <Empty title="Đang tải…" />
        ) : data.rows.length === 0 ? (
          <Empty title="Chưa có phiếu hoàn nào">
            Lập phiếu hoàn từ chi tiết hóa đơn ở trang Hóa đơn và ca.
          </Empty>
        ) : (
          <div className="mt-3 min-w-0">
            <Grid
              labels={[
                "Phiếu",
                ...(merged ? ["Chi nhánh"] : []),
                "Hóa đơn gốc",
                "Thời gian",
                "Món hoàn",
                "Số tiền",
                "Hoàn bằng",
                "Người làm",
                "Duyệt",
                "Lý do",
                "Hóa đơn điện tử",
              ]}
              numeric={[merged ? 5 : 4]}
            >
              {data.rows.map((r) => (
                <tr
                  key={r.id}
                  onClick={() => setSelected(r)}
                  className="cursor-pointer border-b border-line-soft align-top last:border-0"
                >
                  <td className="font-semibold whitespace-nowrap">
                    <button
                      type="button"
                      className="row-name text-brand-700"
                      aria-label={"Xem phiếu hoàn " + r.code}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelected(r);
                      }}
                    >
                      {r.code}
                    </button>
                  </td>
                  {merged ? (
                    <td>
                      <BranchName id={r.branchId} />
                    </td>
                  ) : null}
                  <td className="whitespace-nowrap">{r.orderCode}</td>
                  <td className="num whitespace-nowrap">
                    {multiDay ? `${formatShortDate(r.at)} ` : ""}
                    {formatTime(r.at)}
                  </td>
                  <td className="max-w-[260px] px-3 py-3">{r.summary}</td>
                  <td className="num text-right font-semibold whitespace-nowrap text-danger-700">
                    −{formatMoney(r.amount)}
                  </td>
                  <td className="whitespace-nowrap">{r.method}</td>
                  <td className="whitespace-nowrap">{r.by}</td>
                  <td className="whitespace-nowrap">{r.approvedBy ?? "—"}</td>
                  <td className="max-w-[220px] text-ink-2">{r.reason}</td>
                  <td>
                    {r.einvoice.state === "none" ? (
                      <span className="text-subtle">—</span>
                    ) : (
                      <Badge tone={EINVOICE_STATE_TONE[r.einvoice.state]}>{r.einvoice.label}</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </Grid>
            <div className="flex items-center justify-between border-t border-line-soft px-5 py-3 text-[13px] text-subtle">
              <span>
                Hiển thị {data.rows.length} / {data.stats.count}
              </span>
              {data.rows.length < data.stats.count ? (
                <button
                  type="button"
                  onClick={() => void loadMore()}
                  className="font-bold text-brand-700"
                >
                  Xem thêm
                </button>
              ) : null}
            </div>
          </div>
        )}
      </Card>

      <p className="text-[13px] leading-relaxed text-subtle">
        Hoàn tiền ghi vào ca đang mở, không sửa hóa đơn gốc; tiền mặt hoàn trừ vào tiền mặt lý
        thuyết của ca. Số tiền hoàn tính theo tiền khách thực trả của từng món. Món trả lại cộng lại
        kho làm ở Giai đoạn 4.
      </p>

      {selected ? (
        <BranchIn branch={selected.branchId}>
          <RefundDetail
            r={selected}
            canReprint={reprintAt.includes(selected.branchId)}
            onClose={() => setSelected(null)}
          />
        </BranchIn>
      ) : null}
    </div>
  );
}

function RefundDetail({
  r,
  canReprint,
  onClose,
}: {
  r: RefundRow;
  canReprint: boolean;
  onClose: () => void;
}) {
  const apiFetch = useBranchApi();
  const link = useBranchLink();
  const { place } = useBranchScope();
  const [busy, setBusy] = useState(false);
  async function reprint() {
    setBusy(true);
    try {
      const res = await apiFetch<PrintOutcome>(`/api/refunds/${r.id}/print`, {
        method: "POST",
      });
      printed(res, `Đã gửi lệnh in lại ${r.code}`);
    } catch (e) {
      toast.error("Chưa in được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Phiếu hoàn ${r.code}`}
      description={`${place ? `${place} · ` : ""}Hóa đơn ${r.orderCode} · ${formatDateTime(r.at)} · ${r.shift}`}
      footer={
        <>
          <Button onClick={onClose}>Đóng</Button>
          {canReprint ? (
            <Button variant="primary" loading={busy} onClick={() => void reprint()}>
              <Printer size={16} /> In lại phiếu hoàn
            </Button>
          ) : null}
        </>
      }
    >
      <div className="flex flex-col gap-4 text-sm">
        <div className="num flex flex-col rounded-card border border-line-soft">
          {r.items.map((i, k) => (
            <div
              key={k}
              className="flex justify-between gap-3 border-b border-line-soft px-4 py-2.5 last:border-0"
            >
              <span>
                {i.kind === "ITEM"
                  ? `${i.quantity.toLocaleString("vi-VN", { maximumFractionDigits: 3 })}${
                      Number.isInteger(i.quantity) ? "" : ` ${i.unit}`
                    } × ${i.name}`
                  : i.name}
              </span>
              <span className="font-semibold text-danger-700">−{formatMoney(i.amount)}</span>
            </div>
          ))}
          <div className="flex justify-between bg-sunk px-4 py-2.5 font-bold">
            <span>Tiền hoàn</span>
            <span>−{formatMoney(r.amount)}đ</span>
          </div>
        </div>
        <dl className="grid grid-cols-[130px_1fr] gap-x-3 gap-y-1.5">
          <dt className="text-subtle">Hoàn bằng</dt>
          <dd>{r.method}</dd>
          <dt className="text-subtle">Người lập</dt>
          <dd>{r.by}</dd>
          <dt className="text-subtle">Người duyệt</dt>
          <dd>{r.approvedBy ?? "— (người lập có quyền hoàn tiền)"}</dd>
          <dt className="text-subtle">Lý do</dt>
          <dd>{r.reason}</dd>
          <dt className="text-subtle">Đã in lại</dt>
          <dd>{r.printCount} lần</dd>
        </dl>
        {r.einvoice.state !== "none" ? (
          <Notice
            tone={
              r.einvoice.state === "failed" ? "red" : r.einvoice.state === "done" ? "green" : "gold"
            }
          >
            Hóa đơn điện tử: <b>{r.einvoice.label}</b>
            {r.einvoice.state === "waiting" ? ". Gửi khi hóa đơn gốc đã phát hành và có mạng." : ""}
            {r.einvoice.error ? <div className="mt-1 text-xs">{r.einvoice.error}</div> : null}
            <div className="mt-1">
              <Link href={link("/quan-ly/hoa-don-dien-tu")} className="font-semibold underline">
                Mở trang Hóa đơn điện tử
              </Link>
            </div>
          </Notice>
        ) : null}
      </div>
    </Dialog>
  );
}
