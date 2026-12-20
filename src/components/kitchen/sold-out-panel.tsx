"use client";

import { useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatMoney, formatTime } from "@/lib/format";
import { matchesSearch } from "@/lib/text";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { useApi } from "@/lib/client/use-api";
import { toast } from "@/components/ui/toast";
import type { KitchenProduct } from "@/modules/kitchen/shared";

// Báo hết món từ bếp (2.3.6, quyết định 62): dùng chung trạng thái "Hết món tạm thời" của thu ngân.

export function SoldOutPanel({
  stations,
  zones,
  onClose,
}: {
  stations: { id: string; name: string }[];
  zones: string[];
  onClose: () => void;
}) {
  const { data, error, reload } = useApi<KitchenProduct[]>("/api/kitchen/products", [
    "menu.sold_out",
    "menu.changed",
  ]);
  const [zone, setZone] = useState<string>(zones.length === 1 ? zones[0] : "all");
  const [q, setQ] = useState("");
  const [confirm, setConfirm] = useState<KitchenProduct | null>(null);
  const [until, setUntil] = useState<"day" | "manual">("day");
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState("");

  const name = (id: string | null) => stations.find((s) => s.id === id)?.name ?? "Không qua bếp";
  const list = data ?? [];
  const outs = list.filter((p) => p.soldOut);
  const selling = list.filter(
    (p) =>
      !p.soldOut &&
      (zone === "all" ? true : p.stationId === zone) &&
      matchesSearch(`${p.name} ${p.categoryName}`, q),
  );

  async function setSoldOut(p: KitchenProduct, soldOut: boolean) {
    setBusy(true);
    try {
      await apiFetch(`/api/menu/products/${p.id}/sold-out`, {
        body: soldOut ? { soldOut, until } : { soldOut },
      });
      setFlash(
        soldOut
          ? `Đã báo hết ${p.name}. Thu ngân không gọi thêm được món này.`
          : `Đã mở lại ${p.name}. Thu ngân gọi được ngay.`,
      );
      setConfirm(null);
      reload();
    } catch (e) {
      toast.error("Không lưu được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const zoneChips = [
    ...stations.filter((s) => zones.length === 0 || zones.includes(s.id)),
    { id: "all", name: "Tất cả" },
  ];

  return (
    <Dialog
      open
      onClose={onClose}
      placement="right"
      className="max-w-[608px]"
      title="Báo hết món"
      description="Khi báo hết, quán ngừng nhận lượt gọi mới. Các phần đã gửi vẫn ở lại màn bếp."
      footer={
        <p className="text-[13px] leading-5 text-subtle">
          Bếp và thu ngân dùng chung trạng thái. Hệ thống lưu người thay đổi và thời gian báo hết
          hoặc mở lại.
        </p>
      }
    >
      <div className="flex flex-col gap-4">
        {flash ? (
          <div
            role="status"
            className="rounded-[12px] border border-brand-200 bg-brand-50 px-3.5 py-3 text-sm font-semibold text-brand-700"
          >
            {flash}
          </div>
        ) : null}
        {error ? <p className="text-sm text-danger-700">{error}</p> : null}

        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold">Đang hết</h2>
            <span className="num rounded-full bg-danger-50 px-2 text-xs font-bold text-danger-700">
              {outs.length}
            </span>
          </div>
          {outs.map((p) => (
            <div
              key={p.id}
              className="flex items-center gap-3 rounded-[14px] border border-danger-100 bg-danger-50/50 px-3.5 py-3"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold">{p.name}</span>
                  <span className="rounded-full bg-danger-600 px-2 py-0.5 text-xs font-semibold text-white">
                    Hết món
                  </span>
                </div>
                <div className="mt-0.5 text-sm text-subtle">
                  {[
                    name(p.stationId),
                    p.soldOutAt ? `báo hết ${formatTime(p.soldOutAt)}` : null,
                    p.soldOutBy,
                    p.manual ? "chờ mở lại" : "tự mở lại đầu ngày mới",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void setSoldOut(p, false)}
                className="h-11 shrink-0 rounded-[12px] border-[1.5px] border-brand-700 bg-white px-4 text-sm font-bold text-brand-700"
              >
                Mở lại
              </button>
            </div>
          ))}
          {outs.length === 0 ? (
            <p className="rounded-[12px] border border-dashed border-line-strong p-3.5 text-center text-sm text-subtle">
              Không có món nào đang hết.
            </p>
          ) : null}
        </div>

        {confirm ? (
          <Dialog
            open
            role="alertdialog"
            label="Xác nhận báo hết món"
            title={`Báo hết “${confirm.name}”?`}
            dismissable={!busy}
            onClose={() => setConfirm(null)}
            footer={
              <>
                <Button data-autofocus disabled={busy} onClick={() => setConfirm(null)}>
                  Quay lại
                </Button>
                <Button
                  variant="danger-solid"
                  loading={busy}
                  onClick={() => void setSoldOut(confirm, true)}
                >
                  Báo hết món này
                </Button>
              </>
            }
          >
            <div className="flex flex-col gap-4">
              {confirm.pendingQty > 0 ? (
                <div className="rounded-[10px] border border-warn-100 bg-warn-50 px-3 py-2.5 text-sm leading-relaxed text-warn-900">
                  Còn <b className="num">{confirm.pendingQty}</b> phần trong phiếu đang chờ:{" "}
                  {confirm.pendingWhere}. Các phần này vẫn hiện trên màn bếp để làm tiếp. Nếu không
                  đủ nguyên liệu, báo thu ngân đổi món cho khách.
                </div>
              ) : null}
              <div className="flex flex-col gap-1.5">
                <div className="text-sm font-semibold text-muted">Tự mở lại</div>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ["day", "Đầu ngày bán hàng mới"],
                      ["manual", "Khi bếp mở lại"],
                    ] as const
                  ).map(([v, t]) => (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={until === v}
                      onClick={() => setUntil(v)}
                      className={cn(
                        "h-11 rounded-[12px] border-[1.5px] px-3.5 text-sm font-semibold",
                        until === v ? "border-brand-700 bg-brand-50" : "border-line-2 bg-white",
                      )}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3 rounded-ctl bg-soft px-3 py-2.5">
                <span className="text-xs font-semibold text-subtle">Thu ngân sẽ thấy</span>
                <div className="flex flex-wrap items-center gap-2.5 rounded-ctl border border-line-2 bg-white px-3 py-2">
                  <span className="text-sm font-semibold">{confirm.name}</span>
                  <span className="num text-sm text-muted">{formatMoney(confirm.price)}</span>
                  <span className="rounded-full bg-sunk-2 px-2 py-0.5 text-xs font-medium text-muted">
                    Hết món
                  </span>
                </div>
              </div>
            </div>
          </Dialog>
        ) : null}

        <div className="flex flex-col gap-2.5">
          <h2 className="text-base font-bold">Đang bán</h2>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex h-11 flex-[1_1_14rem] items-center gap-2 rounded-[12px] border border-line-2 bg-soft px-3">
              <Search size={16} className="text-subtle" />
              <input
                aria-label="Tìm món"
                placeholder="Tìm món…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                className="min-w-0 flex-1 bg-transparent text-base outline-none"
              />
            </label>
            <div
              role="group"
              aria-label="Khu chế biến"
              className="flex flex-wrap rounded-[12px] bg-sunk-2 p-[3px]"
            >
              {zoneChips.map((z) => (
                <button
                  key={z.id}
                  type="button"
                  aria-pressed={zone === z.id}
                  onClick={() => setZone(z.id)}
                  className={cn(
                    "h-9 rounded-[9px] px-3 text-sm font-semibold",
                    zone === z.id ? "bg-white text-brand-950" : "text-muted",
                  )}
                >
                  {z.name}
                </button>
              ))}
            </div>
          </div>
          <div className="overflow-hidden rounded-[14px] border border-line">
            {selling.map((p) => (
              <div
                key={p.id}
                className="flex items-center gap-3 border-b border-line-soft px-3.5 py-2.5 last:border-0 hover:bg-soft"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-base font-semibold">{p.name}</div>
                  <div className="text-xs text-subtle">
                    {formatMoney(p.price)}
                    {p.byWeight ? ` / ${p.unit}` : ""} · {name(p.stationId)}
                    {p.pendingQty ? ` · còn ${p.pendingQty} phần trong phiếu đang chờ` : ""}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setConfirm(p);
                    setUntil("day");
                    setFlash("");
                  }}
                  className="h-11 shrink-0 rounded-[12px] border border-danger-100 bg-white px-3.5 text-sm font-bold text-danger-700"
                >
                  Báo hết
                </button>
              </div>
            ))}
            {data && selling.length === 0 ? (
              <p className="p-5 text-center text-sm text-subtle">Không tìm thấy món.</p>
            ) : null}
            {!data && !error ? (
              <p className="p-5 text-center text-sm text-subtle">Đang tải…</p>
            ) : null}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
