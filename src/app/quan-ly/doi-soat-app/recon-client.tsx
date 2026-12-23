"use client";

import { chipClass } from "@/components/ui/tabs";
import { BranchIn, BranchName } from "@/components/admin/branch-scope";
import { ExportLink } from "@/components/admin/export-link";
import { Find } from "@/components/crm/common";
import { DateInput } from "@/components/admin/date-input";
import { Grid } from "@/components/admin/data-table";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Empty, Notice } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/field";
import { Pills } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi, useBranchLink, useBranchScope } from "@/lib/client/branch-scope";
import { useApi } from "@/lib/client/use-api";
import { cn } from "@/lib/cn";
import { formatDayKey, formatMoney, formatShortDate, formatTime } from "@/lib/format";
import { addDays } from "@/modules/reports/shared";
import type {
  ReceiptView,
  ReconChannel,
  ReconLines,
  ReconReport,
} from "@/modules/app-orders/shared";
import { ReceiveDialog } from "./receive-dialog";

// Trang "Đối soát app" (2.7.4) theo màn "Đối soát app, giao hàng" của bộ giao diện. Đang xem tất cả chi nhánh
// thì số tổng cộng mọi nơi, mỗi app của mỗi chi nhánh một dòng; xem từng đơn, đánh dấu đã nhận, hủy lần nhận
// đều làm ở chi nhánh của dòng đó.

type Preset = "month" | "last" | "7d" | "custom";

const PAGE = 100;
const percent = (part: number, whole: number) =>
  whole > 0
    ? `${((part / whole) * 100).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%`
    : null;

/** Số tiền trừ: "−25.000", không có thì gạch ngang. */
const minus = (v: number) => (v ? `${v > 0 ? "−" : "+"}${formatMoney(Math.abs(v))}` : "–");

function monthBefore(today: string) {
  const end = addDays(`${today.slice(0, 8)}01`, -1);
  return { from: `${end.slice(0, 8)}01`, to: end };
}

export function ReconClient({ canEditChannels }: { canEditChannels: boolean }) {
  const link = useBranchLink();
  const { all, options } = useBranchScope();
  const merged = all && options.length > 1;
  const [preset, setPreset] = useState<Preset>("month");
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [receiving, setReceiving] = useState<ReconChannel | null>(null);
  const [voiding, setVoiding] = useState<ReceiptView | null>(null);

  const params = range ? `?${new URLSearchParams(range)}` : "";
  const { data, error } = useApi<ReconReport>(`/api/app-orders${params}`, ["app.changed"]);
  useEffect(() => {
    if (error) toast.error("Không tải được đối soát", error);
  }, [error]);
  // Chưa chọn kỳ thì máy chủ lấy tháng này
  const shown = range ?? (data ? { from: data.from, to: data.to } : null);

  function pick(p: Preset) {
    setPreset(p);
    const today = data?.today;
    if (!today || p === "custom") return;
    if (p === "month") setRange({ from: `${today.slice(0, 8)}01`, to: today });
    if (p === "last") setRange(monthBefore(today));
    if (p === "7d") setRange({ from: addDays(today, -6), to: today });
  }

  const t = data?.total;
  const opened = data?.channels.find((c) => c.channelId === openId);
  const costs = t ? t.commission + t.fee : 0;
  const exportHref = `/api/app-orders?${new URLSearchParams({ ...(shown ?? {}), export: "xlsx" })}`;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Bán hàng", "Đối soát app"]}
        title="Đối soát app"
        description="Tiền phải nhận từ các app giao đồ ăn, sau chiết khấu và phí."
        actions={<ExportLink href={exportHref} />}
      />

      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            ["month", "Tháng này"],
            ["last", "Tháng trước"],
            ["7d", "7 ngày"],
            ["custom", "Chọn ngày"],
          ] as const
        ).map(([p, text]) => (
          <button key={p} type="button" className={chipClass(preset === p)} onClick={() => pick(p)}>
            {text}
          </button>
        ))}
        {preset === "custom" && shown ? (
          <span className="flex flex-wrap items-center gap-2 text-sm">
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
          </span>
        ) : shown ? (
          <span className="text-[13px] text-subtle">
            {formatDayKey(shown.from)} – {formatDayKey(shown.to)}
          </span>
        ) : null}
      </div>

      {data?.earlier ? (
        <Notice className="flex flex-wrap items-center justify-between gap-3">
          <span>
            Còn <b>{formatMoney(data.earlier.net)}đ</b> của {data.earlier.lines} đơn, phiếu hoàn
            trước ngày {formatDayKey(data.from)} chưa đánh dấu đã nhận.
          </span>
          <button
            type="button"
            className="font-bold underline"
            onClick={() => {
              setPreset("custom");
              setRange({ from: data.earlier!.from, to: addDays(data.from, -1) });
            }}
          >
            Xem các ngày đó
          </button>
        </Notice>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-card bg-brand-950 px-5 py-4 text-white">
          <div className="text-[13px] text-white/70">Phải nhận từ app</div>
          <div className="num mt-1 text-[24px] font-bold" data-testid="phai-nhan">
            {t ? `${formatMoney(t.net)}đ` : "—"}
          </div>
          <div className="mt-0.5 text-xs text-white/70">{t ? `${t.orders} đơn trong kỳ` : " "}</div>
        </div>
        <Tile label="Đã nhận" value={t ? `${formatMoney(t.settled)}đ` : "—"} tone="brand" />
        <Tile
          label="Còn phải nhận"
          value={t ? `${formatMoney(t.remaining)}đ` : "—"}
          hint={t?.openLines ? `${t.openLines} đơn, phiếu hoàn` : undefined}
          tone={t?.remaining ? "danger" : undefined}
        />
        <Tile
          label="Chiết khấu, phí app"
          value={t ? `${formatMoney(costs)}đ` : "—"}
          hint={
            t && percent(costs, t.amount) ? `${percent(costs, t.amount)} doanh thu app` : undefined
          }
        />
      </div>

      {!data ? (
        <Card>
          <Empty title="Đang tải…" />
        </Card>
      ) : !data.hasAppChannel && data.channels.length === 0 ? (
        <Card>
          <Empty title="Chưa có app nào">
            Thêm app kèm % chiết khấu và phí mỗi đơn
            {canEditChannels ? (
              <>
                {" "}
                ở{" "}
                <Link href={link("/quan-ly/bang-gia")} className="font-semibold text-brand-700">
                  Kênh bán, bảng giá
                </Link>
              </>
            ) : (
              " ở trang Kênh bán, bảng giá"
            )}
            , sau đó thu ngân nhập đơn ở nút “Đơn từ app”.
          </Empty>
        </Card>
      ) : (
        <Card className="min-w-0 overflow-hidden">
          <CardHeader
            title="Theo app"
            description={
              merged
                ? "Cộng mọi chi nhánh. Lọc một chi nhánh để xem từng đơn và đánh dấu đã nhận."
                : "Bấm vào một app để xem từng đơn"
            }
          />
          <div className="mt-3 min-w-0">
            <Grid
              labels={[
                "App",
                "Số đơn",
                "Doanh thu theo giá kênh",
                "Hoàn tiền",
                "Chiết khấu",
                "Phí",
                "Phải nhận",
                "Đã nhận",
                "Còn lại",
                ...(merged ? [] : [""]),
              ]}
              numeric={[1, 2, 3, 4, 5, 6, 7, 8]}
              pinActions={!merged}
            >
              {data.channels.map((c) => (
                <tr
                  key={c.channelId}
                  className="border-b border-line-soft last:border-0"
                  data-testid={`app-${c.name}`}
                >
                  <td>
                    {merged ? (
                      <b>{c.name}</b>
                    ) : (
                      <button
                        type="button"
                        aria-expanded={openId === c.channelId}
                        onClick={() => setOpenId(openId === c.channelId ? null : c.channelId)}
                        className="flex items-center gap-1.5 text-left font-semibold text-brand-700 hover:underline"
                      >
                        <ChevronDown
                          size={16}
                          className={cn(
                            "shrink-0 transition-transform",
                            openId !== c.channelId && "-rotate-90",
                          )}
                        />
                        {c.name}
                      </button>
                    )}
                    {c.deleted ? (
                      <div className="pl-[22px] text-xs text-subtle">kênh đã xóa</div>
                    ) : null}
                    {c.counterPaid ? (
                      <div className="pl-[22px] text-xs text-subtle">
                        thêm {c.counterPaid} đơn tài xế trả tại quầy
                      </div>
                    ) : null}
                    {c.earlier ? (
                      <div className="num pl-[22px] text-xs text-gold-900">
                        kỳ trước còn {formatMoney(c.earlier.net)}đ
                      </div>
                    ) : null}
                  </td>
                  <td className="num text-right">{c.orders}</td>
                  <td className="num text-right">{formatMoney(c.gross)}</td>
                  <td className="num text-right text-danger-700">{minus(c.refunds)}</td>
                  <td className="num text-right text-danger-700">{minus(c.commission)}</td>
                  <td className="num text-right text-danger-700">{minus(c.fee)}</td>
                  <td className="num text-right font-bold">{formatMoney(c.net)}</td>
                  <td className="num text-right">{formatMoney(c.settled)}</td>
                  <td
                    className={cn(
                      "num text-right font-bold",
                      c.remaining ? "text-danger-700" : "text-subtle",
                    )}
                  >
                    {formatMoney(c.remaining)}
                  </td>
                  {/* Ghim bên phải để máy tính bảng không phải kéo ngang mới thấy nút */}
                  {merged ? null : (
                    <td className="text-right whitespace-nowrap">
                      {c.openLines ? (
                        <Button size="sm" onClick={() => setReceiving(c)}>
                          Đánh dấu đã nhận
                        </Button>
                      ) : c.orders ? (
                        <Badge tone="green">Đã nhận đủ</Badge>
                      ) : null}
                    </td>
                  )}
                </tr>
              ))}
            </Grid>
          </div>
          <p className="border-t border-line-soft px-5 py-3 text-[13px] leading-relaxed text-subtle">
            Đơn app thanh toán bằng “app đối soát”: không tính vào tiền mặt trong két, nằm ở khoản
            phải nhận cho tới khi đánh dấu đã nhận. Chiết khấu và phí lấy theo lúc nhập đơn.
          </p>
        </Card>
      )}

      {data && shown && opened ? (
        <BranchIn branch={opened.branchId}>
          <LinesCard
            key={opened.channelId}
            channelId={opened.channelId}
            name={opened.name}
            from={data.from}
            to={data.to}
          />
        </BranchIn>
      ) : null}

      {data?.receipts.length ? <ReceiptsCard receipts={data.receipts} onVoid={setVoiding} /> : null}

      {receiving && data ? (
        <BranchIn branch={receiving.branchId}>
          <ReceiveDialog
            channel={receiving}
            from={data.from}
            to={data.to}
            today={data.today}
            onClose={() => setReceiving(null)}
          />
        </BranchIn>
      ) : null}
      {voiding ? (
        <BranchIn branch={voiding.branchId}>
          <VoidDialog receipt={voiding} onClose={() => setVoiding(null)} />
        </BranchIn>
      ) : null}
    </div>
  );
}

function Tile({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "danger" | "brand";
}) {
  return (
    <div className="rounded-card border border-line bg-white px-5 py-4">
      <div className="text-[13px] text-subtle">{label}</div>
      <div
        className={cn(
          "num mt-1 text-[24px] font-bold",
          tone === "danger" && "text-danger-700",
          tone === "brand" && "text-brand-700",
        )}
      >
        {value}
      </div>
      {hint ? <div className="mt-0.5 text-xs text-subtle">{hint}</div> : null}
    </div>
  );
}

type LineFilter = "all" | "open" | "done";

/** Từng đơn, phiếu hoàn của một app trong kỳ: dò với bảng kê app gửi. */
function LinesCard({
  channelId,
  name,
  from,
  to,
}: {
  channelId: string;
  name: string;
  from: string;
  to: string;
}) {
  const [filter, setFilter] = useState<LineFilter>("all");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const { data, error } = useApi<ReconLines>(
    `/api/app-orders/lines?${new URLSearchParams({ channelId, from, to })}`,
    ["app.changed"],
  );
  const lines = useMemo(
    () => (data?.from === from && data.to === to ? data.lines : null),
    [data, from, to],
  );
  const rows = useMemo(() => {
    const key = q.trim().toUpperCase();
    return (lines ?? []).filter(
      (l) =>
        (filter === "all" || (filter === "open") === !l.receipt) &&
        (!key || l.appOrderCode.toUpperCase().includes(key) || l.orderCode.includes(key)),
    );
  }, [lines, filter, q]);
  const open = lines?.filter((l) => !l.receipt).length ?? 0;

  return (
    <Card className="min-w-0 overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 px-5 pt-5">
        <h2 className="text-[17px] font-bold">Từng đơn của {name}</h2>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Pills
            value={filter}
            onChange={(v) => {
              setFilter(v);
              setLimit(PAGE);
            }}
            items={[
              { value: "all", label: "Tất cả" },
              { value: "open", label: `Chưa nhận${lines ? ` ${open}` : ""}` },
              { value: "done", label: "Đã nhận" },
            ]}
          />
          <Find q={q} set={setQ} hint="Mã đơn app, mã đơn" label="Tìm đơn app" />
        </div>
      </div>
      {!lines ? (
        <Empty title={error ?? "Đang tải…"} />
      ) : rows.length === 0 ? (
        <Empty title={lines.length ? "Không có đơn khớp bộ lọc" : "Chưa có đơn nào trong kỳ"} />
      ) : (
        <>
          <div className="mt-3 min-w-0">
            <Grid
              labels={[
                "Mã đơn app",
                "Đơn",
                "Lúc",
                "App đối soát",
                "Chiết khấu",
                "Phí",
                "Phải nhận",
                "Trạng thái",
              ]}
              numeric={[3, 4, 5, 6]}
            >
              {rows.slice(0, limit).map((l) => (
                <tr key={l.id} className="border-b border-line-soft last:border-0">
                  <td className="font-semibold">{l.appOrderCode}</td>
                  <td className="whitespace-nowrap">
                    {l.orderCode}
                    {l.refundCode ? (
                      <span className="text-danger-700"> · hoàn {l.refundCode}</span>
                    ) : null}
                  </td>
                  <td className="num whitespace-nowrap">
                    {formatShortDate(l.at)} {formatTime(l.at)}
                  </td>
                  <td className="num text-right">{formatMoney(l.amount)}</td>
                  <td className="num text-right text-danger-700">{minus(l.commission)}</td>
                  <td className="num text-right text-danger-700">{minus(l.fee)}</td>
                  <td className="num text-right font-semibold">{formatMoney(l.net)}</td>
                  <td>
                    {l.receipt ? (
                      <Badge tone="green">Đã nhận · {l.receipt.code}</Badge>
                    ) : (
                      <Badge tone="amber">Chưa nhận</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </Grid>
          </div>
          {rows.length > limit ? (
            <div className="border-t border-line-soft px-5 py-3 text-center">
              <Button onClick={() => setLimit((n) => n + PAGE)}>
                Xem thêm ({rows.length - limit} dòng)
              </Button>
            </div>
          ) : null}
        </>
      )}
    </Card>
  );
}

function ReceiptsCard({
  receipts,
  onVoid,
}: {
  receipts: ReceiptView[];
  onVoid: (r: ReceiptView) => void;
}) {
  const { all, options } = useBranchScope();
  const merged = all && options.length > 1;
  return (
    <Card className="min-w-0 overflow-hidden">
      <CardHeader title="Các lần nhận tiền" description="Đánh dấu nhầm thì hủy rồi làm lại" />
      <div className="mt-3 min-w-0">
        <Grid
          labels={[
            "Mã",
            ...(merged ? ["Chi nhánh"] : []),
            "App",
            "Đơn của ngày",
            "Ngày nhận",
            "Phải nhận",
            "App chuyển",
            "Lệch",
            "Ghi chú",
            "",
          ]}
          numeric={[4, 5, 6].map((i) => (merged ? i + 1 : i))}
          pinActions
        >
          {receipts.map((r) => (
            <tr
              key={r.id}
              className={cn(
                "border-b border-line-soft align-top last:border-0",
                r.voided && "text-subtle",
              )}
            >
              <td className="font-semibold whitespace-nowrap">{r.code}</td>
              {merged ? (
                <td>
                  <BranchName id={r.branchId} />
                </td>
              ) : null}
              <td>{r.channel}</td>
              <td className="num whitespace-nowrap">
                {r.dayFrom === r.dayTo
                  ? formatDayKey(r.dayFrom)
                  : `${formatDayKey(r.dayFrom).slice(0, 5)} – ${formatDayKey(r.dayTo)}`}
                <div className="text-xs text-subtle">{r.lineCount} đơn, phiếu hoàn</div>
              </td>
              <td className="num whitespace-nowrap">
                {formatDayKey(r.receivedDay)}
                <div className="text-xs text-subtle">{r.by}</div>
              </td>
              <td className={cn("num text-right", r.voided && "line-through")}>
                {formatMoney(r.expected)}
              </td>
              <td className={cn("num text-right font-semibold", r.voided && "line-through")}>
                {formatMoney(r.received)}
              </td>
              <td
                className={cn(
                  "num text-right",
                  !!r.difference && !r.voided && "font-semibold text-danger-700",
                )}
              >
                {r.difference
                  ? `${r.difference > 0 ? "+" : "−"}${formatMoney(Math.abs(r.difference))}`
                  : "–"}
              </td>
              <td className="max-w-[260px] text-ink-2">
                {r.voided ? `Đã hủy: ${r.voided.reason} (${r.voided.by})` : (r.note ?? "")}
              </td>
              <td className="text-right whitespace-nowrap">
                {r.voided ? (
                  <Badge>Đã hủy</Badge>
                ) : (
                  <button
                    type="button"
                    className="font-semibold text-danger-700 hover:underline"
                    onClick={() => onVoid(r)}
                  >
                    Hủy
                  </button>
                )}
              </td>
            </tr>
          ))}
        </Grid>
      </div>
    </Card>
  );
}

function VoidDialog({ receipt, onClose }: { receipt: ReceiptView; onClose: () => void }) {
  const apiFetch = useBranchApi();
  const { place } = useBranchScope();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    try {
      await apiFetch(`/api/app-orders/receipts/${receipt.id}/void`, {
        body: { reason: reason.trim() },
      });
      toast.success(`Đã hủy ${receipt.code}`, "Các đơn trở về chưa nhận.");
      onClose();
    } catch (e) {
      toast.error("Chưa hủy được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Hủy lần nhận ${receipt.code}`}
      description={`${place ? `${place} · ` : ""}${receipt.channel} · ${receipt.lineCount} đơn, phiếu hoàn · ${formatMoney(receipt.received)}đ. Các đơn sẽ trở về chưa nhận.`}
      dismissable={!busy}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Thôi
          </Button>
          <Button
            variant="danger-solid"
            loading={busy}
            disabled={!reason.trim()}
            onClick={() => void submit()}
          >
            Hủy lần nhận
          </Button>
        </>
      }
    >
      <Field label="Lý do" required>
        <Input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={200}
          placeholder="Ví dụ: chọn nhầm kỳ"
          data-autofocus
        />
      </Field>
    </Dialog>
  );
}
