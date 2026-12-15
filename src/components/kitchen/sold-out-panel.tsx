"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Search, X } from "lucide-react";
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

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

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex justify-end bg-[rgba(10,26,20,0.52)]"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Báo hết món"
        className="animate-pop flex h-full w-[38rem] max-w-full flex-col bg-white shadow-pop"
      >
        <div className="flex items-start gap-3 border-b border-line-soft px-5 pt-5 pb-3.5">
          <div className="flex-1">
            <h1 className="text-xl font-bold">Báo hết món</h1>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              Món báo hết bị khóa ngay ở thu ngân (sau này cả điện thoại phục vụ và thực đơn QR).
              Phần đã gửi xuống bếp vẫn làm bình thường.
            </p>
          </div>
          <button
            type="button"
            aria-label="Đóng"
            onClick={onClose}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-sunk text-ink"
          >
            <X size={18} />
          </button>
        </div>

        <div className="thin-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 pt-4 pb-5">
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
                className="flex items-center gap-3 rounded-[14px] border border-danger-100 bg-[#fdf6f4] px-3.5 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-bold">{p.name}</span>
                    <span className="rounded-full bg-danger-600 px-2 py-0.5 text-[0.7rem] font-bold text-white">
                      HẾT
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
            <div
              role="alertdialog"
              aria-label="Xác nhận báo hết món"
              className="flex flex-col gap-3 rounded-[16px] border-2 border-danger-600 bg-white p-4 shadow-lift"
            >
              <div className="text-lg font-bold">Báo hết “{confirm.name}”?</div>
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
              <div className="flex items-center gap-3 rounded-[12px] bg-[#f6f5f1] px-3 py-2.5">
                <span className="text-xs font-semibold text-subtle">Thu ngân sẽ thấy</span>
                <div className="flex items-center gap-2.5 rounded-[12px] border border-line-2 bg-white px-3 py-2 opacity-60">
                  <span className="text-sm font-semibold">{confirm.name}</span>
                  <span className="num text-sm text-muted">{formatMoney(confirm.price)}</span>
                  <span className="rounded-full bg-sunk-2 px-2 py-0.5 text-[0.7rem] font-bold text-muted">
                    Hết món
                  </span>
                </div>
              </div>
              <div className="flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setConfirm(null)}
                  className="h-12 rounded-[12px] border border-line-2 bg-white px-4 text-base font-semibold"
                >
                  Không
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void setSoldOut(confirm, true)}
                  className="h-12 rounded-[12px] bg-danger-600 px-5 text-base font-bold text-white disabled:opacity-60"
                >
                  Báo hết món này
                </button>
              </div>
            </div>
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

        <div className="border-t border-line-soft bg-soft px-5 py-3 text-sm leading-relaxed text-subtle">
          Dùng chung một trạng thái với “Hết món tạm thời” ở thu ngân: báo ở đâu cũng khóa ở mọi nơi
          gọi món. Mỗi lần báo hết, mở lại đều ghi ai làm, lúc nào.
        </div>
      </section>
    </div>,
    document.body,
  );
}
