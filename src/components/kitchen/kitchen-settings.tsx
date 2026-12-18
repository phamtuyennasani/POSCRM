"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Check, ChevronLeft, Search, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { matchesSearch } from "@/lib/text";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { useApi } from "@/lib/client/use-api";
import { ApprovalCancelled, useApproval } from "@/components/auth/approval";
import { toast } from "@/components/ui/toast";
import { P } from "@/modules/auth/permissions";
import type { KitchenProduct } from "@/modules/kitchen/shared";
import { ring, unlockBell } from "@/lib/client/bell";
import {
  saveKitchenPrefs,
  useKitchenPrefs,
  type KitchenFont,
  type KitchenPrefs,
  type KitchenTone,
  type KitchenView,
} from "./prefs";

// Cài đặt màn hình bếp (quyết định 60, 63, 64): thiết bị, khu, đồng hồ, chuông, cách xem lưu trên máy
// này; danh sách món ẩn áp dụng mọi màn bếp.

type Station = { id: string; name: string };

export function KitchenSettings({ stations }: { stations: Station[] }) {
  const { prefs, loaded } = useKitchenPrefs();
  return (
    <div className="flex min-h-screen flex-col bg-[#f2f0ea] text-ink">
      <header className="flex flex-wrap items-center gap-3.5 bg-brand-950 px-5 py-2.5 text-white">
        <Link
          href="/bep"
          className="flex h-10 items-center gap-2 rounded-[10px] bg-white/10 pr-3.5 pl-2.5 text-sm font-semibold"
        >
          <ChevronLeft size={16} /> Màn hình bếp
        </Link>
        <h1 className="text-lg font-bold">Cài đặt màn hình bếp</h1>
        <span className="ml-auto rounded-full bg-white/10 px-3 py-1.5 text-sm text-[#dcebe3]">
          Thiết bị: {prefs.name || "Chưa đặt tên"}
        </span>
      </header>
      {loaded ? <Form initial={prefs} stations={stations} /> : null}
    </div>
  );
}

function Card({
  title,
  note,
  children,
  badge,
}: {
  title: string;
  note?: string;
  children: ReactNode;
  badge?: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3.5 rounded-[18px] border border-line-2 bg-white px-5 py-4.5">
      <div className="flex items-center gap-2.5">
        <h2 className="flex-1 text-lg font-bold">{title}</h2>
        {badge}
      </div>
      {note ? <p className="-mt-2 text-sm leading-relaxed text-subtle">{note}</p> : null}
      {children}
    </section>
  );
}

function Row({ label, hint, children }: { label: ReactNode; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3.5">
      <div className="min-w-[12rem] flex-1 text-base font-semibold">
        {label}
        {hint ? (
          <small className="mt-0.5 block text-xs font-normal text-subtle">{hint}</small>
        ) : null}
      </div>
      {children}
    </div>
  );
}

function Switch({
  on,
  label,
  onChange,
}: {
  on: boolean;
  label: string;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={cn(
        "flex h-[30px] w-[52px] rounded-full p-[3px]",
        on ? "justify-end bg-brand-700" : "justify-start bg-line-strong",
      )}
    >
      <span className="h-6 w-6 rounded-full bg-white shadow" />
    </button>
  );
}

function Segment<T extends string>({
  value,
  options,
  label,
  onChange,
  disabled,
}: {
  value: T;
  options: [T, string][];
  label: string;
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn("flex rounded-[12px] bg-sunk-2 p-[3px]", disabled && "opacity-45")}
    >
      {options.map(([v, t]) => (
        <button
          key={v}
          type="button"
          disabled={disabled}
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={cn(
            "h-9 rounded-[9px] px-3 text-sm font-semibold",
            value === v ? "bg-white text-brand-950" : "text-muted",
          )}
        >
          {t}
        </button>
      ))}
    </div>
  );
}

function Stepper({
  value,
  label,
  onDec,
  onInc,
}: {
  value: number;
  label: string;
  onDec: () => void;
  onInc: () => void;
}) {
  return (
    <div className="flex items-center overflow-hidden rounded-[12px] border border-line-2">
      <button
        type="button"
        aria-label={`Giảm ${label}`}
        onClick={onDec}
        className="h-11 w-11 bg-soft text-xl"
      >
        −
      </button>
      <span className="num min-w-[5.5rem] text-center text-base font-bold">{value} phút</span>
      <button
        type="button"
        aria-label={`Tăng ${label}`}
        onClick={onInc}
        className="h-11 w-11 bg-soft text-xl"
      >
        +
      </button>
    </div>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");

function Form({ initial, stations }: { initial: KitchenPrefs; stations: Station[] }) {
  const [d, setD] = useState<KitchenPrefs>(initial);
  const [saved, setSaved] = useState("");
  const set = (patch: Partial<KitchenPrefs>) => {
    setD((x) => ({ ...x, ...patch }));
    setSaved("");
  };
  // Lưu rỗng là mọi khu (cả khu thêm sau); trên màn cài đặt hiện tất cả đều được chọn
  const [picked, setPicked] = useState<string[]>(() => {
    const valid = initial.zones.filter((id) => stations.some((s) => s.id === id));
    return valid.length ? valid : stations.map((s) => s.id);
  });
  const noZone = stations.length > 0 && picked.length === 0;
  const flipZone = (id: string) => {
    setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
    setSaved("");
  };

  function save() {
    if (noZone) return;
    const all = stations.every((st) => picked.includes(st.id));
    saveKitchenPrefs({
      ...d,
      zones: all ? [] : stations.filter((st) => picked.includes(st.id)).map((st) => st.id),
    });
    setSaved("Đã lưu. Màn bếp áp dụng ngay.");
  }

  return (
    <>
      <div className="mx-auto flex w-full max-w-[80rem] flex-1 flex-wrap items-start gap-4.5 px-5 pt-5">
        <div className="flex min-w-0 flex-[1_1_30rem] flex-col gap-4.5">
          <Card title="Thiết bị này">
            <Row label="Tên màn hình" hint="Hiện ở đầu màn bếp, để biết màn nào đặt ở khu nào">
              <input
                value={d.name}
                maxLength={40}
                placeholder="Ví dụ: Màn bếp nóng 1"
                onChange={(e) => set({ name: e.target.value })}
                className="h-11 flex-[1_1_14rem] rounded-[12px] border border-line-2 px-3 text-base"
              />
            </Row>
            <Row
              label="Cỡ chữ"
              hint={
                {
                  md: "Hợp với tablet đặt sát bếp",
                  lg: "Hợp với tablet 10 inch hoặc màn đặt cách 1–2 mét",
                  xl: "Tivi treo xa nên chọn cỡ này",
                }[d.font]
              }
            >
              <Segment<KitchenFont>
                label="Cỡ chữ"
                value={d.font}
                onChange={(font) => set({ font })}
                options={[
                  ["md", "Vừa"],
                  ["lg", "Lớn"],
                  ["xl", "Rất lớn"],
                ]}
              />
            </Row>
            <Row
              label="Giữ màn hình luôn sáng"
              hint="Không tự tắt trong cả ca (trình duyệt cần hỗ trợ)"
            >
              <Switch
                on={d.awake}
                label="Giữ màn hình luôn sáng"
                onChange={(awake) => set({ awake })}
              />
            </Row>
          </Card>

          <Card
            title="Khu chế biến hiện trên màn này"
            note="Món thuộc khu không chọn sẽ không hiện ở màn này. Chọn tất cả thì khu mới thêm sau cũng hiện."
          >
            <div className="flex flex-col gap-2">
              {stations.map((s) => {
                const on = picked.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => flipZone(s.id)}
                    className={cn(
                      "flex items-center gap-3 rounded-[14px] border-[1.5px] px-3.5 py-3 text-left",
                      on ? "border-brand-700 bg-brand-50" : "border-line-2 bg-white",
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-6 w-6 items-center justify-center rounded-[7px] border-2 text-white",
                        on ? "border-brand-700 bg-brand-700" : "border-line-strong bg-white",
                      )}
                    >
                      {on ? <Check size={14} /> : null}
                    </span>
                    <span className="text-base font-semibold">{s.name}</span>
                  </button>
                );
              })}
              {stations.length === 0 ? (
                <p className="text-sm text-subtle">
                  Quán chưa có khu chế biến. Thêm ở Quản lý → Khu chế biến.
                </p>
              ) : null}
            </div>
            {noZone ? (
              <div
                role="alert"
                className="rounded-[10px] border border-danger-100 bg-[#fdf1ef] px-3 py-2.5 text-sm font-semibold text-danger-700"
              >
                Chọn ít nhất một khu để màn này có món hiện lên.
              </div>
            ) : null}
          </Card>

          <Card
            title="Đồng hồ chờ"
            note="Đồng hồ đếm từ lúc gửi bếp. Món và thẻ bàn đổi màu theo hai ngưỡng dưới đây."
          >
            <Row
              label={
                <span className="flex items-center gap-2.5">
                  <span className="h-3.5 w-3.5 rounded-[4px] bg-warn-500" />
                  Chuyển vàng sau
                </span>
              }
            >
              <Stepper
                value={d.yellow}
                label="ngưỡng vàng"
                onDec={() => set({ yellow: Math.max(1, d.yellow - 1) })}
                onInc={() => set({ yellow: Math.min(d.red - 1, d.yellow + 1) })}
              />
            </Row>
            <Row
              label={
                <span className="flex items-center gap-2.5">
                  <span className="h-3.5 w-3.5 rounded-[4px] bg-danger-600" />
                  Chuyển đỏ sau
                </span>
              }
            >
              <Stepper
                value={d.red}
                label="ngưỡng đỏ"
                onDec={() => set({ red: Math.max(d.yellow + 1, d.red - 1) })}
                onInc={() => set({ red: Math.min(120, d.red + 1) })}
              />
            </Row>
            <div className="flex overflow-hidden rounded-[12px] text-sm font-bold">
              <span className="num flex-1 bg-[#0e7a57] px-3 py-2.5 text-white">
                00:00 – {pad(d.yellow - 1)}:59 · Đúng giờ
              </span>
              <span className="num flex-1 bg-warn-500 px-3 py-2.5">
                {pad(d.yellow)}:00 – {pad(d.red - 1)}:59 · Hơi lâu
              </span>
              <span className="num flex-1 bg-danger-600 px-3 py-2.5 text-white">
                Từ {pad(d.red)}:00 · Quá lâu
              </span>
            </div>
          </Card>
        </div>

        <div className="flex min-w-0 flex-[1_1_30rem] flex-col gap-4.5">
          <Card title="Chuông và thông báo">
            <Row
              label="Chuông khi có phiếu mới, báo hủy"
              hint="Thẻ phiếu mới viền vàng tới khi bấm xem"
            >
              <Switch
                on={d.bell}
                label="Chuông khi có phiếu mới"
                onChange={(bell) => set({ bell })}
              />
            </Row>
            <Row label="Kiểu chuông">
              <div className="flex flex-wrap items-center gap-2">
                <Segment<KitchenTone>
                  label="Kiểu chuông"
                  value={d.tone}
                  disabled={!d.bell}
                  onChange={(tone) => set({ tone })}
                  options={[
                    ["one", "Một tiếng"],
                    ["three", "Ba tiếng"],
                    ["loop", "Lặp tới khi xem"],
                  ]}
                />
                <button
                  type="button"
                  disabled={!d.bell}
                  onClick={async () => {
                    if (await unlockBell()) ring(d.tone === "one" ? "one" : "three");
                    else
                      toast.error(
                        "Trình duyệt chưa cho phát âm thanh",
                        "Kiểm tra âm lượng của máy",
                      );
                  }}
                  className="h-11 rounded-[12px] border border-line-2 bg-white px-3.5 text-sm font-semibold disabled:opacity-45"
                >
                  Nghe thử
                </button>
              </div>
            </Row>
            <div className="h-px bg-line-soft" />
            <Row label="Báo hủy món" hint="Luôn hiện, kèm người hủy, người duyệt và giờ">
              <span className="rounded-full bg-sunk-2 px-3 py-1.5 text-sm font-semibold text-muted">
                Luôn bật
              </span>
            </Row>
            <Row
              label="Báo chuyển bàn, ghép bàn"
              hint="Ví dụ “Bàn 10 ghép vào Bàn 9”, món đang làm giữ nguyên"
            >
              <Switch
                on={d.notices}
                label="Báo chuyển bàn, ghép bàn"
                onChange={(notices) => set({ notices })}
              />
            </Row>
            <Row
              label="Báo khi thu ngân nhắc món"
              hint="Món được nhắc đẩy lên đầu khi xem theo ưu tiên"
            >
              <Switch
                on={d.remind}
                label="Báo khi thu ngân nhắc món"
                onChange={(remind) => set({ remind })}
              />
            </Row>
          </Card>

          <HiddenItems />

          <Card title="Cách xem khi mở màn">
            <Row label="Cách xem mặc định">
              <Segment<KitchenView>
                label="Cách xem mặc định"
                value={d.view}
                onChange={(view) => set({ view })}
                options={[
                  ["table", "Theo bàn"],
                  ["priority", "Ưu tiên"],
                  ["item", "Gộp theo món"],
                ]}
              />
            </Row>
            <Row
              label="Hiện cột “Chờ mang ra”"
              hint="Tắt nếu bếp không theo dõi món đã xong chờ mang ra"
            >
              <Switch
                on={d.ready}
                label="Hiện cột Chờ mang ra"
                onChange={(ready) => set({ ready })}
              />
            </Row>
          </Card>
        </div>
      </div>

      <div className="sticky bottom-0 mt-5 flex flex-wrap items-center gap-3 border-t border-line-2 bg-white px-5 py-3.5">
        {saved ? (
          <span
            role="status"
            className="rounded-[10px] bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-700"
          >
            {saved}
          </span>
        ) : null}
        <span className="min-w-[16rem] flex-1 text-sm text-subtle">
          Thiết bị, khu, đồng hồ, chuông và cách xem chỉ áp dụng cho màn này. Danh sách món ẩn áp
          dụng cho mọi màn bếp và lưu ngay.
        </span>
        <Link
          href="/bep"
          className="flex h-12 items-center rounded-[12px] border border-line-2 bg-white px-4.5 text-base font-semibold"
        >
          Về màn bếp
        </Link>
        <button
          type="button"
          onClick={save}
          disabled={noZone}
          className="h-12 rounded-[12px] bg-brand-700 px-5.5 text-base font-bold text-white disabled:opacity-45"
        >
          Lưu cài đặt
        </button>
      </div>
    </>
  );
}

/** Ẩn món khỏi màn bếp (2.3.8, quyết định 63): cần quyền sửa thực đơn hoặc PIN quản lý. */
function HiddenItems() {
  const withApproval = useApproval();
  const { data, reload } = useApi<KitchenProduct[]>("/api/kitchen/products", [
    "menu.changed",
    "kitchen.items",
  ]);
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const list = data ?? [];
  const hidden = list.filter((p) => p.hidden);
  const candidates = list
    .filter((p) => !p.hidden && matchesSearch(`${p.name} ${p.categoryName}`, q))
    // Gợi ý món không qua bếp (không gán khu) lên trước
    .sort((a, b) => Number(!!a.stationId) - Number(!!b.stationId))
    .slice(0, 30);

  async function toggle(p: KitchenProduct, hide: boolean) {
    setBusy(true);
    try {
      await withApproval(
        {
          permission: P.MENU,
          what: hide ? `ẩn ${p.name} khỏi màn bếp` : `hiện lại ${p.name} trên màn bếp`,
        },
        (approval) =>
          apiFetch("/api/kitchen/hidden", { body: { productId: p.id, hidden: hide }, approval }),
      );
      toast.success(hide ? `Đã ẩn ${p.name} khỏi màn bếp` : `${p.name} hiện lại trên màn bếp`);
      reload();
    } catch (e) {
      if (!(e instanceof ApprovalCancelled)) toast.error("Chưa lưu được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      title="Ẩn món khỏi màn bếp"
      note="Món không cần chế biến như bia lon, nước suối, khăn lạnh. Vẫn tính tiền, vẫn in phiếu nếu gán khu chế biến, chỉ không hiện trên màn bếp."
      badge={
        <span className="rounded-full bg-gold-50 px-2.5 py-1 text-xs font-semibold text-gold-900">
          Cần PIN quản lý · áp dụng mọi màn
        </span>
      }
    >
      <div className="flex flex-wrap gap-2">
        {hidden.map((p) => (
          <span
            key={p.id}
            className="flex h-10 items-center gap-1.5 rounded-full bg-sunk pr-1.5 pl-3 text-sm font-semibold"
          >
            {p.name}
            <button
              type="button"
              disabled={busy}
              aria-label={`Bỏ ẩn ${p.name}`}
              onClick={() => void toggle(p, false)}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-muted"
            >
              <X size={14} />
            </button>
          </span>
        ))}
        {data && hidden.length === 0 ? (
          <span className="py-2 text-sm text-subtle">Chưa ẩn món nào.</span>
        ) : null}
        <button
          type="button"
          aria-expanded={adding}
          onClick={() => setAdding((v) => !v)}
          className="h-10 rounded-full border-[1.5px] border-dashed border-brand-200 bg-white px-3.5 text-sm font-bold text-brand-700"
        >
          + Thêm món
        </button>
      </div>
      {adding ? (
        <div className="flex flex-col overflow-hidden rounded-[14px] border border-line-2">
          <label className="flex h-11 items-center gap-2 border-b border-line-soft bg-soft px-3">
            <Search size={16} className="text-subtle" />
            <input
              autoFocus
              aria-label="Tìm món để ẩn"
              placeholder="Tìm món…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="min-w-0 flex-1 bg-transparent text-base outline-none"
            />
          </label>
          <div className="thin-scroll max-h-72 overflow-y-auto">
            {candidates.map((p) => (
              <button
                key={p.id}
                type="button"
                disabled={busy}
                onClick={() => void toggle(p, true)}
                className="flex w-full items-center gap-2.5 border-b border-line-soft px-3.5 py-2.5 text-left last:border-0 hover:bg-soft"
              >
                <span className="flex-1 text-sm font-semibold">{p.name}</span>
                <span className="text-xs text-subtle">
                  {p.stationId ? p.categoryName : "Không qua bếp"}
                </span>
                <span className="text-sm font-bold text-brand-700">Ẩn</span>
              </button>
            ))}
            {candidates.length === 0 ? (
              <p className="p-3.5 text-sm text-subtle">Không tìm thấy món.</p>
            ) : null}
          </div>
        </div>
      ) : null}
    </Card>
  );
}
