"use client";

import { useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Switch } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { toast } from "@/components/ui/toast";
import { useApproval } from "@/components/auth/approval";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { newKey } from "@/lib/client/key";
import { formatDateTime, formatQty, formatTime } from "@/lib/format";
import { isManualSoldOut } from "@/modules/menu/sold-out";
import { matchesSearch } from "@/lib/text";
import { cn } from "@/lib/cn";
import { P } from "@/modules/auth/permissions";
import { useOrderTitle, usePos } from "./pos-app";
import { markNoticesSeen, usePosPrefs, type PosPrefs } from "./prefs";

// Rời đơn còn món chưa gửi bếp (1A.5.13)
export function LeaveDialog({ next, onClose }: { next: () => void; onClose: () => void }) {
  const { order, sendKitchen, removeItem } = usePos();
  const title = useOrderTitle();
  const [busy, setBusy] = useState<"" | "drop" | "send">("");
  if (!order) return null;
  const drafts = order.items.filter((i) => i.status === "DRAFT");
  const go = () => {
    onClose();
    next();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title={`${title} còn ${drafts.length} món chưa gửi bếp`}
      footer={
        <>
          <Button size="lg" onClick={onClose}>
            Ở lại
          </Button>
          <Button
            size="lg"
            variant="danger"
            loading={busy === "drop"}
            onClick={async () => {
              setBusy("drop");
              for (const d of drafts) await removeItem(d);
              setBusy("");
              go();
            }}
          >
            Bỏ món nháp
          </Button>
          <Button
            size="lg"
            variant="primary"
            loading={busy === "send"}
            onClick={async () => {
              setBusy("send");
              const ok = await sendKitchen();
              setBusy("");
              if (ok) go();
            }}
            data-testid="gui-bep-roi-di"
          >
            Gửi bếp và rời đi
          </Button>
        </>
      }
    >
      <p className="text-[15px] text-ink-2">
        {drafts.map((d) => `${formatQty(Math.round(d.quantity * 1000))} ${d.name}`).join(", ")} đang
        ở trạng thái nháp, bếp chưa nhận. Gửi bếp trước khi chuyển sang đơn khác?
      </p>
    </Dialog>
  );
}

const KEYS: [string[], string][] = [
  [["F2"], "Bán mang về"],
  [["F3"], "Tìm món"],
  [["F4"], "Tìm bàn"],
  [["F8"], "Đơn từ app giao đồ ăn"],
  [["F10"], "Gửi bếp"],
  [["F9"], "Thanh toán"],
  [["+", "−"], "Tăng giảm số lượng món đang chọn"],
  [["Enter"], "Ở ô tìm: thêm món duy nhất tìm được, hoặc món có đúng mã vừa quét"],
  [["Ctrl", "L"], "Khóa màn hình"],
  [["?"], "Bảng phím tắt này"],
];

export function HelpDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog open onClose={onClose} size="md" title="Phím tắt thu ngân">
      <div className="grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
        {KEYS.map(([keys, text]) => (
          <div key={text} className="flex items-center gap-2.5 text-sm">
            <span className="flex gap-1">
              {keys.map((k) => (
                <kbd
                  key={k}
                  className="min-w-8 rounded-[7px] border border-line-2 bg-sunk px-2 py-1 text-center text-xs font-bold"
                >
                  {k}
                </kbd>
              ))}
            </span>
            {text}
          </div>
        ))}
      </div>
    </Dialog>
  );
}

function Seg<T extends string>({
  value,
  onChange,
  items,
}: {
  value: T;
  onChange: (v: T) => void;
  items: [T, string][];
}) {
  return (
    <div className="flex w-fit rounded-[11px] bg-sunk-2 p-1">
      {items.map(([v, label]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={cn(
            "h-9 rounded-[8px] px-3.5 text-sm font-semibold",
            value === v ? "bg-white shadow-sm" : "text-subtle",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

// Tùy chọn hiển thị riêng máy này (1A.5.18)
export function PrefsDialog({ onClose }: { onClose: () => void }) {
  const [prefs, set] = usePosPrefs();
  const { setup } = usePos();
  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title="Tùy chọn hiển thị"
      description="Lưu riêng trên máy này"
    >
      <div className="flex flex-col gap-4">
        <Field group label="Xếp món ở thực đơn">
          <Seg<PosPrefs["menuSort"]>
            value={prefs.menuSort}
            onChange={(v) => set({ menuSort: v })}
            items={[
              ["popular", "Món hay bán lên đầu"],
              ["menu", "Theo thứ tự thực đơn"],
            ]}
          />
        </Field>
        <Field group label="Cỡ ô món">
          <Seg<PosPrefs["tileSize"]>
            value={prefs.tileSize}
            onChange={(v) => set({ tileSize: v })}
            items={[
              ["sm", "Nhỏ"],
              ["md", "Vừa"],
              ["lg", "Lớn"],
            ]}
          />
        </Field>
        <Switch
          checked={prefs.showComboParts}
          onChange={(v) => set({ showComboParts: v })}
          text="Hiện thành phần combo trong đơn"
        />
        <Switch
          checked={prefs.jumpToMenu}
          onChange={(v) => set({ jumpToMenu: v })}
          text="Mở bàn xong nhảy sang thực đơn"
        />
        <Switch
          checked={prefs.noticeBell}
          onChange={(v) => set({ noticeBell: v })}
          text="Kêu chuông khi bếp báo món xong, hết món"
        />
        <p className="text-[13px] text-subtle">
          Món mới thêm vào đơn đang hiện ở {setup.settings.newItemsFirst ? "đầu" : "cuối"} danh sách
          (chủ quán đổi ở Cài đặt chung → Gọi món, bếp).
        </p>
      </div>
    </Dialog>
  );
}

// Hết món tạm thời: bật tắt ngay tại thu ngân (1A.5.15)
export function SoldOutDialog({ onClose }: { onClose: () => void }) {
  const { catalog, reloadCatalog } = usePos();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const list = catalog.products
    .filter((p) => matchesSearch(`${p.name} ${p.code}`, q))
    .sort((a, b) => Number(b.soldOut) - Number(a.soldOut));
  const today = new Date().toDateString();
  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title="Hết món tạm thời"
      description="Món hết hiện mờ ở thực đơn, không gọi được; tự bán lại theo giờ cài đặt"
    >
      <label className="mb-3 flex h-11 items-center gap-2 rounded-[11px] border border-line-2 px-3">
        <Search size={16} className="text-subtle" />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Tìm món"
          className="h-full flex-1 bg-transparent text-sm outline-none"
        />
      </label>
      <div className="flex flex-col">
        {list.map((p) => (
          <div
            key={p.id}
            className="flex items-center gap-3 border-b border-line-soft py-2.5 last:border-0"
          >
            <div className="flex-1">
              <div className="font-semibold">{p.name}</div>
              <div className="text-xs text-subtle">
                {!p.soldOut
                  ? "Đang bán"
                  : isManualSoldOut(p.soldOutUntil)
                    ? "Đang hết · chờ mở lại"
                    : `Đang hết${p.soldOutUntil ? ` · tự bán lại ${new Date(p.soldOutUntil).toDateString() === today ? formatTime(p.soldOutUntil) : formatDateTime(p.soldOutUntil)}` : ""}`}
              </div>
            </div>
            <Switch
              checked={!p.soldOut}
              disabled={busy === p.id}
              label={`${p.name} đang bán`}
              onChange={async (on) => {
                setBusy(p.id);
                try {
                  const r = await apiFetch<{ noticeId: string | null }>(
                    `/api/menu/products/${p.id}/sold-out`,
                    { body: { soldOut: !on } },
                  );
                  // Chính máy này bấm thì không tính là thông báo mới (quyết định 69)
                  if (r.noticeId) markNoticesSeen([r.noticeId]);
                  await reloadCatalog();
                  toast.success(on ? `${p.name} bán lại` : `${p.name} đã báo hết`);
                } catch (e) {
                  toast.error("Chưa đổi được", errorMessage(e));
                } finally {
                  setBusy(null);
                }
              }}
            />
          </div>
        ))}
      </div>
    </Dialog>
  );
}

// Món ngoài thực đơn (1A.5.12): dùng riêng cho đơn này (cần quyền sửa giá hoặc PIN) hoặc lưu vào thực đơn
export function CustomItemDialog({ onClose }: { onClose: () => void }) {
  const { catalog, mutate, me, can, addItems, reloadCatalog } = usePos();
  const withApproval = useApproval();
  const [name, setName] = useState("");
  const [price, setPrice] = useState<number | null>(null);
  const [qty, setQty] = useState(1);
  const [stationId, setStationId] = useState(catalog.stations[0]?.id ?? "");
  const [categoryId, setCategoryId] = useState(
    catalog.categories.find((c) => !c.parentId)?.id ?? "",
  );
  const [busy, setBusy] = useState<"" | "once" | "save">("");
  const valid = name.trim() && price !== null;

  async function once() {
    setBusy("once");
    const r = await mutate(
      (o) =>
        withApproval(
          { permission: P.PRICE_EDIT, what: "thêm món ngoài thực đơn", userName: me.name },
          (approval) =>
            apiFetch(`/api/orders/${o.id}/custom-items`, {
              body: { name: name.trim(), price, quantity: qty, stationId: stationId || null },
              approval,
              idempotencyKey: newKey("custom"),
            }),
        ),
      { ok: `Đã thêm ${name.trim()}` },
    );
    setBusy("");
    if (r) onClose();
  }

  async function save() {
    setBusy("save");
    try {
      const p = await apiFetch<{ id: string }>("/api/admin/menu/products", {
        body: {
          name: name.trim(),
          price,
          categoryId,
          unit: "phần",
          kind: "NORMAL",
          taxRate: "DEFAULT",
          active: true,
          stationId: stationId || null,
        },
      });
      await reloadCatalog();
      if (await addItems([{ productId: p.id, quantity: qty }])) onClose();
    } catch (e) {
      toast.error("Chưa lưu được món", errorMessage(e));
    } finally {
      setBusy("");
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title="Món ngoài thực đơn"
      description="Ví dụ món khách đặt riêng. Thêm cho đơn này cần quyền sửa giá hoặc PIN quản lý."
      footer={
        <>
          {can(P.MENU) ? (
            <Button
              size="lg"
              disabled={!valid || !categoryId}
              loading={busy === "save"}
              onClick={() => void save()}
            >
              Lưu vào thực đơn
            </Button>
          ) : null}
          <Button
            size="lg"
            variant="dark"
            disabled={!valid}
            loading={busy === "once"}
            onClick={() => void once()}
          >
            Chỉ dùng cho đơn này
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Tên món" required>
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ví dụ: Cua rang me"
            maxLength={200}
          />
        </Field>
        <div className="grid grid-cols-[1fr_110px] gap-3">
          <Field label="Giá bán" required>
            <MoneyInput value={price} onChange={setPrice} />
          </Field>
          <Field label="Số lượng">
            <Input
              inputMode="numeric"
              value={String(qty)}
              onChange={(e) => setQty(Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1))}
            />
          </Field>
        </div>
        <Field label="Khu chế biến">
          <Select value={stationId} onChange={(e) => setStationId(e.target.value)}>
            {catalog.stations.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
            <option value="">Không in phiếu bếp</option>
          </Select>
        </Field>
        {can(P.MENU) ? (
          <Field label="Nhóm món (khi lưu vào thực đơn)">
            <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              {catalog.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.parentId ? "— " : ""}
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
      </div>
    </Dialog>
  );
}

// Máy in lỗi (1A.6.4): hiện ngay trên thu ngân
export function PrintersDialog({ onClose }: { onClose: () => void }) {
  const { printers, can, setDialog, order } = usePos();
  return (
    <Dialog open onClose={onClose} size="md" title="Máy in">
      <div className="flex flex-col gap-2">
        {printers.map((p) => (
          <div
            key={p.id}
            className={cn(
              "rounded-[12px] border px-4 py-3",
              p.ok ? "border-line" : "border-warn-500/50 bg-warn-50",
            )}
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold">{p.name}</span>
              <span
                className={cn("text-sm font-semibold", p.ok ? "text-brand-700" : "text-warn-900")}
              >
                {p.ok ? "Đang chạy" : "Không phản hồi"}
              </span>
            </div>
            {!p.ok && p.error ? <p className="mt-1 text-xs text-warn-900">{p.error}</p> : null}
          </div>
        ))}
        <p className="mt-2 text-[13px] text-subtle">
          Phiếu chưa in được nằm chờ trong hàng đợi và tự in khi máy in chạy lại; khu chế biến có
          máy dự phòng thì tự chuyển sang máy đó. In lại phiếu ở Lịch sử gửi bếp của từng đơn.
        </p>
        <div className="flex gap-2">
          {order ? (
            <Button onClick={() => setDialog({ kind: "history" })} variant="outline">
              Lịch sử gửi bếp đơn này
            </Button>
          ) : null}
          {can(P.SYSTEM) ? (
            <Link
              href="/quan-ly/he-thong"
              className="inline-flex h-10 items-center rounded-[11px] border border-line-2 px-3.5 text-sm font-semibold"
            >
              Xem hàng đợi in
            </Link>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}
