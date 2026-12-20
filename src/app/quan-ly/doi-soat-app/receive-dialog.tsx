"use client";

import { DateInput } from "@/components/admin/date-input";
import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, Input } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { toast } from "@/components/ui/toast";
import { ApiError, apiFetch, errorMessage } from "@/lib/client/api";
import { newKey } from "@/lib/client/key";
import { useApi } from "@/lib/client/use-api";
import { cn } from "@/lib/cn";
import { formatDayKey, formatMoney, formatShortDate, formatTime } from "@/lib/format";
import type { ReconChannel, ReconLines } from "@/modules/app-orders/shared";

const REASONS = ["App trừ quảng cáo", "App trừ thuế", "App trừ khuyến mại quán chịu"];
const STEP = 200;

/**
 * Đánh dấu đã nhận tiền từ một app (2.7.4, quyết định 83): mọi đơn chưa nhận trong kỳ được chọn sẵn, bỏ
 * chọn đơn app chưa trả; số app chuyển lệch số phải nhận thì phải ghi lý do.
 */
export function ReceiveDialog({
  channel,
  from,
  to,
  today,
  onClose,
}: {
  channel: ReconChannel;
  from: string;
  to: string;
  today: string;
  onClose: () => void;
}) {
  const { data, error, reload } = useApi<ReconLines>(
    `/api/app-orders/lines?${new URLSearchParams({ channelId: channel.channelId, from, to })}`,
  );
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(STEP);
  const [typed, setTyped] = useState<number | null | undefined>(undefined); // chưa gõ: bằng số phải nhận
  const [day, setDay] = useState(today);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(() => newKey("recv"));

  const lines = useMemo(() => data?.lines.filter((l) => !l.receipt) ?? [], [data]);
  const chosen = lines.filter((l) => !skipped.has(l.id));
  const expected = chosen.reduce((s, l) => s + l.net, 0);
  const received = typed === undefined ? Math.max(0, expected) : typed;
  const difference = (received ?? 0) - expected;
  const search = q.trim().toUpperCase();
  const visible = search
    ? lines.filter(
        (l) => l.appOrderCode.toUpperCase().includes(search) || l.orderCode.includes(search),
      )
    : lines;
  const allOn = chosen.length === lines.length;

  let blocked: string | null = null;
  if (!data) blocked = "Đang tải đơn…";
  else if (!lines.length) blocked = "Không còn đơn nào chưa nhận trong kỳ";
  else if (!chosen.length) blocked = "Chọn ít nhất một đơn app đã trả";
  else if (expected < 0) blocked = "Số phải nhận đang âm, chọn thêm đơn để app trừ vào";
  else if (received === null) blocked = "Nhập số tiền app chuyển";
  else if (difference && !note.trim()) blocked = "Số tiền lệch: ghi lý do";

  function toggle(id: string, on: boolean) {
    setSkipped((s) => {
      const next = new Set(s);
      if (on) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function submit() {
    if (blocked || busy) return;
    setBusy(true);
    try {
      const r = await apiFetch<{ code: string; received: number }>("/api/app-orders/receipts", {
        body: {
          channelId: channel.channelId,
          lineIds: chosen.map((l) => l.id),
          expected,
          received,
          receivedDay: day,
          note: note.trim() || null,
        },
        idempotencyKey: key,
      });
      toast.success(
        `Đã ghi ${r.code}`,
        `${channel.name} chuyển ${formatMoney(r.received)}đ cho ${chosen.length} đơn, phiếu hoàn.`,
      );
      onClose();
    } catch (e) {
      toast.error("Chưa đánh dấu được", errorMessage(e));
      // Máy khác vừa đánh dấu: tải lại danh sách, lần bấm sau là một lệnh mới
      if (e instanceof ApiError && e.code === "CONFLICT") {
        setKey(newKey("recv"));
        reload();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={`Nhận tiền từ ${channel.name}`}
      description={`Đơn chưa nhận, ngày bán hàng ${formatDayKey(from)} – ${formatDayKey(to)}. Bỏ chọn đơn app chưa trả.`}
      dismissable={!busy}
      footer={
        <>
          <div className="mr-auto">
            <div className="text-[13px] text-subtle">
              Phải nhận của {chosen.length} đơn, phiếu hoàn đã chọn
            </div>
            <div className="num text-[24px] font-bold text-brand-700" data-testid="phai-nhan-chon">
              {formatMoney(expected)}đ
            </div>
          </div>
          <Button size="lg" onClick={onClose} disabled={busy}>
            Thôi
          </Button>
          <Button
            size="lg"
            variant="primary"
            loading={busy}
            disabled={!!blocked}
            title={blocked ?? undefined}
            onClick={() => void submit()}
          >
            Đánh dấu đã nhận
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Số tiền app chuyển" required>
            <MoneyInput value={received} onChange={setTyped} data-testid="app-chuyen" />
          </Field>
          <Field label="Ngày nhận" required>
            <DateInput
              value={day}
              max={today}
              onChange={(e) => e.target.value && setDay(e.target.value)}
            />
          </Field>
        </div>
        {chosen.length && received !== null && difference ? (
          <Notice tone={difference < 0 ? "red" : "gold"}>
            App chuyển {difference < 0 ? "thiếu" : "dư"} <b>{formatMoney(Math.abs(difference))}đ</b>{" "}
            so với số phải nhận. Ghi lý do, hoặc bỏ chọn đơn app chưa trả.
          </Notice>
        ) : null}
        <div className="flex flex-col gap-2">
          <Field label={difference ? "Lý do lệch" : "Ghi chú"} required={!!difference}>
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={200}
              placeholder={difference ? "Ví dụ: app trừ phí quảng cáo" : "Không bắt buộc"}
            />
          </Field>
          {/* Để ngoài nhãn: chạm vào chữ "Lý do lệch" không được chọn nhầm lý do đầu tiên */}
          {difference ? (
            <div className="flex flex-wrap gap-2">
              {REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setNote(r)}
                  className={cn(
                    "h-9 rounded-full border px-3 text-[13px] font-semibold",
                    note === r
                      ? "border-brand-700 bg-brand-50 text-brand-700"
                      : "border-line-2 bg-white hover:bg-sunk",
                  )}
                >
                  {r}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="rounded-[14px] border border-line-soft">
          <div className="flex flex-wrap items-center gap-3 border-b border-line-soft px-4 py-2.5">
            <Checkbox
              checked={lines.length > 0 && allOn}
              indeterminate={chosen.length > 0 && !allOn}
              disabled={!lines.length}
              onChange={(v) => setSkipped(v ? new Set() : new Set(lines.map((l) => l.id)))}
              label={
                <span className="font-semibold">
                  Đã chọn {chosen.length}/{lines.length}
                </span>
              }
            />
            <label className="ml-auto flex h-9 w-[200px] items-center gap-2 rounded-[10px] border border-line-2 px-3">
              <Search size={14} className="text-subtle" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Tìm mã đơn app"
                aria-label="Tìm mã đơn app"
                className="min-w-0 flex-1 bg-transparent text-sm outline-none"
              />
            </label>
          </div>
          <div className="thin-scroll max-h-[300px] overflow-y-auto">
            {error ? (
              <p className="px-4 py-6 text-center text-sm text-danger-700">{error}</p>
            ) : null}
            {data && !visible.length ? (
              <p className="px-4 py-6 text-center text-sm text-subtle">
                {lines.length ? "Không có mã khớp" : "Không còn đơn nào chưa nhận trong kỳ"}
              </p>
            ) : null}
            {visible.slice(0, limit).map((l) => (
              <div
                key={l.id}
                className="flex items-center gap-3 border-b border-line-soft px-4 py-2 last:border-0"
              >
                <div className="min-w-0 flex-1">
                  <Checkbox
                    checked={!skipped.has(l.id)}
                    onChange={(v) => toggle(l.id, v)}
                    label={
                      <span>
                        <b>{l.appOrderCode}</b>{" "}
                        <span className="num text-xs text-subtle">
                          · {l.orderCode}
                          {l.refundCode ? ` · hoàn ${l.refundCode}` : ""} · {formatShortDate(l.at)}{" "}
                          {formatTime(l.at)}
                        </span>
                      </span>
                    }
                  />
                </div>
                <span
                  className={cn(
                    "num text-right text-sm font-semibold",
                    l.net < 0 && "text-danger-700",
                    skipped.has(l.id) && "text-ghost",
                  )}
                >
                  {formatMoney(l.net)}
                </span>
              </div>
            ))}
            {visible.length > limit ? (
              <div className="px-4 py-2 text-center">
                <Button size="sm" onClick={() => setLimit((n) => n + STEP)}>
                  Xem thêm ({visible.length - limit})
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
