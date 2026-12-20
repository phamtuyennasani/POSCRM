"use client";

import { useId, useState } from "react";
import { Search, ShieldCheck } from "lucide-react";
import { DialogSplit } from "@/components/ui/dialog-split";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { MoneyInput } from "@/components/ui/money-input";
import { Pills } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { ApprovalCancelled, useApproval } from "@/components/auth/approval";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { formatMoney } from "@/lib/format";
import { mulRatio } from "@/lib/money";
import { lineAmount } from "@/lib/quantity";
import { matchesSearch } from "@/lib/text";
import { P } from "@/modules/auth/permissions";
import { classifyChoice, MISMATCH_LABEL } from "@/modules/price-lists/shared";
import { useOrderTitle, usePos } from "./pos-app";
import type { CatalogProduct, OrderView } from "./types";

// Đổi bảng giá cho đơn (2.6.4) và sửa giá niêm yết từ thu ngân (2.6.5), KE-HOACH 5.3.

/** Tiền hàng nếu tính lại các món đã gọi theo một bảng giá (prices trống là giá niêm yết). */
function itemsTotalWith(order: OrderView, prices: Record<string, number> | null) {
  return order.items.reduce((sum, i) => {
    if (i.status === "CANCELLED" || i.status === "PENDING_CONFIRM") return sum;
    // Món sửa giá tay, món ngoài thực đơn giữ nguyên
    if (!i.productId || i.originalPrice != null) return sum + i.amount;
    const unit = prices?.[i.variantId ?? i.productId] ?? i.listedPrice ?? i.unitPrice;
    const gross = lineAmount(
      unit + i.modifierTotal,
      Math.round((i.quantity - i.returnedQty) * 1000),
    );
    const cut =
      i.discountRate != null ? mulRatio(gross, i.discountRate, 10000) : Math.min(i.discount, gross);
    return sum + gross - cut;
  }, 0);
}

export function PriceListDialog({ onClose }: { onClose: () => void }) {
  const { order, priceInfo, catalog, me, mutate } = usePos();
  const title = useOrderTitle();
  const withApproval = useApproval();
  const saved =
    !priceInfo || priceInfo.needsChoice
      ? null
      : priceInfo.mode === "AUTO"
        ? "auto"
        : (priceInfo.current?.id ?? "listed");
  const groupName = useId();
  const [choice, setChoice] = useState<string | null>(saved);
  const [scope, setScope] = useState<"all" | "new">("all");
  const [busy, setBusy] = useState(false);
  if (!order || !priceInfo) return null;

  const matches = priceInfo.lists.filter((l) => !l.mismatch);
  const others = priceInfo.lists.filter((l) => l.mismatch);
  const pricesOf = (id: string | null) =>
    catalog.priceLists.find((l) => l.id === id)?.prices ?? null;
  const autoId = matches.length === 1 ? matches[0].id : null;
  const listOf = (c: string | null) => (c === "auto" ? autoId : c === "listed" ? null : c);
  const needsApproval = (c: string) =>
    c !== "auto" && classifyChoice(matches, listOf(c)).needsApproval;
  const needPin = (c: string) => needsApproval(c) && me.grants[P.PRICE_EDIT] !== "ALL";
  const now = order.totals.itemsTotal;
  const after = choice && scope === "all" ? itemsTotalWith(order, pricesOf(listOf(choice))) : now;
  const manual = order.items.filter(
    (i) => i.originalPrice != null && i.status !== "CANCELLED",
  ).length;

  const options: { value: string; label: string; text: string; tag?: string }[] = [
    // Nhiều bảng cùng khớp thì không có "tự động": phải chọn một bảng hoặc giữ giá niêm yết
    ...(matches.length > 1
      ? []
      : [
          {
            value: "auto",
            label: "Tự động",
            text: matches.length
              ? `Đang khớp: ${matches[0].name}`
              : "Không bảng nào khớp, tính giá niêm yết",
          },
        ]),
    ...matches.map((l) => ({ value: l.id, label: l.name, text: "Đang khớp với đơn này" })),
    { value: "listed", label: "Giá niêm yết", text: "Giá trên thực đơn" },
    ...others.map((l) => ({
      value: l.id,
      label: l.name,
      text: "Không khớp với đơn này lúc này",
      tag: MISMATCH_LABEL[l.mismatch!],
    })),
  ];

  async function save() {
    if (!choice) return;
    setBusy(true);
    const r = await mutate(
      (o) =>
        withApproval(
          { permission: P.PRICE_EDIT, what: "đổi bảng giá của đơn", userName: me.name },
          (approval) =>
            apiFetch<{ repriced: number }>(`/api/orders/${o.id}/price-list`, {
              body: { version: o.version, choice, reprice: scope === "all" },
              approval,
            }),
        ),
      { ok: "Đã đổi bảng giá của đơn" },
    );
    setBusy(false);
    if (r) onClose();
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title="Bảng giá của đơn"
      description={`${title} · ${order.code} · tiền hàng ${formatMoney(now)}đ`}
      footer={
        <>
          <Button size="lg" onClick={onClose}>
            Đóng
          </Button>
          <Button
            size="lg"
            variant="primary"
            loading={busy}
            disabled={!choice || (choice === saved && after === now)}
            onClick={() => void save()}
            data-testid="luu-bang-gia"
          >
            {choice && needPin(choice) ? "Tiếp tục · cần duyệt" : "Áp dụng"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {priceInfo.needsChoice ? (
          <p className="rounded-[12px] bg-warn-100 px-3.5 py-2.5 text-sm font-semibold text-warn-900">
            {matches.length} bảng giá cùng khớp: {matches.map((m) => m.name).join(", ")}. Chọn bảng
            áp cho đơn này.
          </p>
        ) : null}
        <div className="flex flex-col gap-2" role="radiogroup" aria-label="Bảng giá">
          {options.map((o) => (
            <label key={o.value} className="choice-row min-h-14">
              <input
                type="radio"
                name={groupName}
                value={o.value}
                checked={choice === o.value}
                onChange={() => setChoice(o.value)}
              />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{o.label}</span>
                <span className="block text-[13px] text-subtle">{o.text}</span>
              </span>
              {o.tag ? (
                <span className="rounded-[7px] bg-sunk-2 px-2 py-0.5 text-xs font-semibold text-muted">
                  {o.tag}
                </span>
              ) : null}
              {needPin(o.value) ? (
                <span className="flex items-center gap-1 text-xs font-semibold text-danger-700">
                  <ShieldCheck size={14} /> Cần PIN
                </span>
              ) : null}
            </label>
          ))}
        </div>
        {order.items.length ? (
          <div className="flex flex-col gap-2">
            <Pills<"all" | "new">
              value={scope}
              onChange={setScope}
              items={[
                { value: "all", label: "Tính lại cả món đã gọi" },
                { value: "new", label: "Chỉ món gọi thêm" },
              ]}
            />
            {choice && scope === "all" ? (
              <div className="num flex justify-between rounded-[12px] bg-sunk/70 px-3.5 py-3 text-[15px]">
                <span className="text-ink-2">Tiền hàng {formatMoney(now)} →</span>
                <b className="text-brand-700" data-testid="tien-hang-moi">
                  {formatMoney(after)}đ
                </b>
              </div>
            ) : null}
            {manual && scope === "all" ? (
              <p className="text-[13px] text-subtle">
                {manual} món đã sửa giá tay giữ nguyên giá tay.
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}

/** Sửa giá niêm yết: chọn món (hoặc mở sẵn từ dòng món), nhập giá mới, quản lý nhập PIN. */
export function ListedPriceDialog({
  product,
  onClose,
}: {
  product?: CatalogProduct;
  onClose: () => void;
}) {
  const { catalog, me, reloadCatalog } = usePos();
  const withApproval = useApproval();
  const [picked, setPicked] = useState<CatalogProduct | null>(product ?? null);
  const [q, setQ] = useState("");
  const [draft, setDraft] = useState<Record<string, number | null>>({});
  const [busy, setBusy] = useState(false);

  const targets = picked
    ? picked.variants.length
      ? picked.variants.map((v) => ({ id: v.id, label: `Cỡ ${v.name}`, price: v.price }))
      : [
          {
            id: picked.id,
            label: picked.byWeight ? `Giá mỗi ${picked.unit}` : "Giá niêm yết",
            price: picked.price,
          },
        ]
    : [];
  const valueOf = (t: { id: string; price: number }) => (t.id in draft ? draft[t.id] : t.price);
  const changed = targets.filter((t) => valueOf(t) !== t.price);
  const empty = targets.some((t) => valueOf(t) === null);
  // Bảng giá đang dùng có giá riêng cho món này: không đổi theo
  const own = catalog.priceLists.flatMap((l) => {
    const p = targets.filter((t) => l.prices[t.id] !== undefined).map((t) => l.prices[t.id]);
    return p.length ? [`${l.name} ${p.map((x) => formatMoney(x)).join(", ")}`] : [];
  });

  async function save() {
    if (!picked || !changed.length || empty) return;
    setBusy(true);
    try {
      await withApproval(
        { permission: P.MENU, what: "sửa giá niêm yết", userName: me.name },
        (approval) =>
          apiFetch(`/api/menu/products/${picked.id}/price`, {
            method: "PUT",
            body: picked.variants.length
              ? { variants: changed.map((t) => ({ id: t.id, price: valueOf(t) })) }
              : { price: valueOf(changed[0]) },
            approval,
          }),
      );
      await reloadCatalog();
      toast.success(`Đã sửa giá ${picked.name}`, "Áp dụng cho món gọi từ bây giờ ở mọi máy.");
      onClose();
    } catch (e) {
      if (!(e instanceof ApprovalCancelled)) toast.error("Chưa sửa được giá", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const list = catalog.products.filter((p) => matchesSearch(`${p.name} ${p.code}`, q));
  const form = picked && (
    <div className="flex flex-col gap-4" key={picked.id}>
      {!product && (
        <div className="border-b border-line pb-4">
          <h3 className="text-lg font-semibold">{picked.name}</h3>
          <p className="mt-1 text-[13px] text-subtle">{picked.code}</p>
        </div>
      )}
      {targets.map((t, i) => (
        <label key={t.id} className="flex items-center gap-3">
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{t.label}</span>
            <span className="num block text-[13px] text-subtle">
              Đang bán {formatMoney(t.price)}đ
            </span>
          </span>
          <span className="w-[46%] max-w-[180px]">
            <MoneyInput
              className="h-12 text-lg"
              data-autofocus={i === 0 || undefined}
              autoFocus={!product && i === 0}
              aria-label={`Giá mới ${t.label}`}
              value={valueOf(t)}
              onChange={(v) => setDraft((d) => ({ ...d, [t.id]: v }))}
            />
          </span>
        </label>
      ))}
      {own.length ? (
        <p className="text-[13px] text-subtle">Giá trên {own.join(", ")} vẫn giữ nguyên.</p>
      ) : null}
      <p className="text-[13px] text-subtle">
        {me.grants[P.MENU] === "ALL" ? "" : "Cần quản lý nhập PIN để duyệt. "}
        Giá cũ, giá mới và người duyệt được ghi vào nhật ký.
      </p>
    </div>
  );
  return (
    <Dialog
      open
      onClose={onClose}
      size={product ? "md" : "xl"}
      flush={!product}
      title={product ? `Sửa giá niêm yết · ${product.name}` : "Sửa giá niêm yết"}
      description="Giá mới áp dụng cho món gọi sau khi lưu ở mọi máy. Món đã gọi giữ nguyên giá cũ."
      footer={
        picked ? (
          <>
            <Button size="lg" onClick={onClose}>
              Đóng
            </Button>
            <Button
              size="lg"
              variant="primary"
              loading={busy}
              disabled={!changed.length || empty}
              onClick={() => void save()}
              data-testid="luu-gia-niem-yet"
            >
              {me.grants[P.MENU] === "ALL" ? "Lưu giá mới" : "Tiếp tục · cần duyệt"}
            </Button>
          </>
        ) : undefined
      }
    >
      {product ? (
        form
      ) : (
        <DialogSplit
          selection={picked?.id}
          onBack={() => {
            setPicked(null);
            setDraft({});
          }}
          backLabel="Chọn món khác"
          toolbar={
            <div className="p-4">
              <label className="flex h-11 items-center gap-2 rounded-ctl border border-line-2 px-3 focus-within:border-brand-700 focus-within:ring-2 focus-within:ring-brand-100">
                <Search size={16} className="text-subtle" />
                <input
                  aria-label="Tìm món cần sửa giá"
                  data-autofocus
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Tìm món cần sửa giá"
                  className="h-full flex-1 bg-transparent text-sm outline-none"
                />
              </label>
            </div>
          }
          list={
            <div className="flex flex-col">
              {list.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={picked?.id === p.id}
                  disabled={busy}
                  onClick={() => {
                    if (p.id !== picked?.id) {
                      setPicked(p);
                      setDraft({});
                    }
                  }}
                  className="flex min-h-16 items-center gap-3 border-b border-line-soft px-4 py-3 text-left last:border-0 hover:bg-soft focus-visible:-outline-offset-2 aria-pressed:bg-brand-50 aria-pressed:shadow-[inset_3px_0_var(--color-brand-700)]"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{p.name}</span>
                    <span className="block text-xs text-subtle">{p.code}</span>
                  </span>
                  <span className="num max-w-[48%] text-right text-[13px] font-semibold">
                    {p.variants.length
                      ? p.variants.map((v) => `${v.name} ${formatMoney(v.price)}`).join(" · ")
                      : `${formatMoney(p.price)}${p.byWeight ? ` /${p.unit}` : ""}`}
                  </span>
                </button>
              ))}
              {list.length === 0 ? (
                <p className="py-6 text-center text-sm text-subtle">Không tìm thấy món</p>
              ) : null}
            </div>
          }
          detail={
            form ? (
              <div className="p-4 sm:p-5">{form}</div>
            ) : (
              <p className="grid h-full place-items-center px-5 text-center text-sm text-subtle">
                Chọn món để xem và sửa giá niêm yết.
              </p>
            )
          }
        />
      )}
    </Dialog>
  );
}
