"use client";

import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import { apiFetch, ApiError } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import { APP_CODE_MAX, normalizeAppCode } from "@/modules/app-orders/shared";
import { usePos } from "./pos-app";

// Nhập đơn từ app giao đồ ăn (2.7.1, KE-HOACH 5.4 "Quy tắc đơn từ app giao đồ ăn"): chọn app, nhập mã
// đơn rồi mở đơn để gọi món. `edit`: sửa app, mã của đơn đang xem khi nhập nhầm.
export function AppOrderDialog({ edit, onClose }: { edit?: boolean; onClose: () => void }) {
  const { catalog, order, openOrder, selectOrder, mutate, reloadFloor } = usePos();
  const editing = edit && order?.appOrderCode ? order : null;
  // App của đơn đang sửa vẫn hiện dù quán vừa ngừng dùng app đó
  const apps =
    editing && !catalog.apps.some((a) => a.id === editing.channelId)
      ? [{ id: editing.channelId!, name: editing.channelName ?? "App" }, ...catalog.apps]
      : catalog.apps;
  const [appId, setAppId] = useState<string | null>(
    editing?.channelId ?? (apps.length === 1 ? apps[0].id : null),
  );
  const [raw, setRaw] = useState(editing?.appOrderCode ?? "");
  const [busy, setBusy] = useState(false);
  // Mã đã nhập trước đó: cho mở ngay đơn kia thay vì nhập lần hai
  const [duplicate, setDuplicate] = useState<{ message: string; orderId: string | null } | null>(
    null,
  );

  // App đã chọn sẵn (chỉ có một app, hoặc đang sửa) thì gõ mã được ngay
  const codeRef = useRef<HTMLInputElement>(null);
  const preset = useRef(!!appId);
  useEffect(() => {
    if (!preset.current) return;
    const t = setTimeout(() => codeRef.current?.select(), 40);
    return () => clearTimeout(t);
  }, []);

  const code = normalizeAppCode(raw);
  const moved = !!editing && appId !== editing.channelId;
  const called = editing?.items.some((i) => i.status !== "CANCELLED") ?? false;
  const ready = !!appId && !!code && code.length <= APP_CODE_MAX;

  function onConflict(e: unknown) {
    if (!(e instanceof ApiError) || e.code !== "CONFLICT") return false;
    const d = e.details as { orderId?: string; open?: boolean } | null;
    setDuplicate({ message: e.message, orderId: d?.open ? (d.orderId ?? null) : null });
    return true;
  }

  async function submit() {
    if (!ready || busy) return;
    setBusy(true);
    if (editing) {
      const r = await mutate(async (o) => {
        try {
          return await apiFetch<{ repriced: number }>(`/api/orders/${o.id}/app`, {
            method: "PUT",
            body: { channelId: appId, appOrderCode: code, version: o.version },
          });
        } catch (e) {
          if (onConflict(e)) return null;
          throw e;
        }
      });
      await reloadFloor();
      if (r) {
        toast.success(
          "Đã sửa đơn app",
          r.repriced ? `${r.repriced} món tính lại theo giá của app mới` : undefined,
        );
        onClose();
      }
    } else if (
      await openOrder(
        { type: "DELIVERY", channelId: appId, appOrderCode: code, guestCount: 1 },
        true,
        onConflict,
      )
    ) {
      onClose();
    }
    setBusy(false);
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={editing ? "Sửa app, mã đơn" : "Đơn từ app giao đồ ăn"}
      description={
        editing
          ? `Đơn ${editing.code}`
          : "Nhập lại đơn vừa nhận trên app để bếp làm và đối soát tiền."
      }
      dismissable={!busy}
      footer={
        <>
          <Button size="lg" onClick={onClose} disabled={busy}>
            Thôi
          </Button>
          <Button
            size="lg"
            variant="primary"
            loading={busy}
            disabled={!ready}
            onClick={() => void submit()}
            data-testid="mo-don-app"
          >
            {editing ? "Lưu" : "Mở đơn, chọn món"}
          </Button>
        </>
      }
    >
      {apps.length === 0 ? (
        <Notice tone="gold">
          Chưa có app nào. Quản lý thêm app kèm % chiết khấu ở Quản lý → Thực đơn → Kênh bán, bảng
          giá.
        </Notice>
      ) : (
        <div className="flex flex-col gap-5">
          <div role="radiogroup" aria-label="App">
            <div className="mb-2 text-sm font-semibold">App</div>
            <div className="grid grid-cols-2 gap-2.5">
              {apps.map((a) => {
                const on = a.id === appId;
                return (
                  <button
                    key={a.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => {
                      setAppId(a.id);
                      setDuplicate(null);
                      codeRef.current?.focus();
                    }}
                    className={cn(
                      "flex min-h-14 items-center justify-between gap-2 rounded-[14px] border-2 px-4 py-2 text-left text-[16px] font-semibold",
                      on
                        ? "border-brand-700 bg-brand-50 text-brand-800"
                        : "border-line-2 bg-white hover:bg-sunk",
                    )}
                  >
                    <span className="min-w-0 break-words">{a.name}</span>
                    {on ? <Check size={18} className="shrink-0" /> : null}
                  </button>
                );
              })}
            </div>
          </div>
          <Field
            label="Mã đơn trên app"
            required
            hint="Mã hiện trên app khi nhận đơn, ví dụ GF-123"
          >
            <Input
              ref={codeRef}
              value={raw}
              onChange={(e) => {
                setRaw(e.target.value);
                setDuplicate(null);
              }}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                void submit();
              }}
              maxLength={APP_CODE_MAX + 5}
              autoComplete="off"
              spellCheck={false}
              className="num h-14 text-[22px]! font-bold! uppercase"
              data-testid="ma-don-app"
            />
          </Field>
          {duplicate ? (
            <Notice tone="red">
              {duplicate.message}.
              {duplicate.orderId ? (
                <button
                  type="button"
                  className="ml-1 font-bold underline"
                  onClick={() => {
                    const id = duplicate.orderId!;
                    onClose();
                    selectOrder(id);
                  }}
                >
                  Mở đơn đó
                </button>
              ) : null}
            </Notice>
          ) : null}
          {moved && called ? (
            <Notice>
              Đổi app thì món đã gọi tính lại theo bảng giá của app mới. Món đã sửa giá tay giữ
              nguyên.
            </Notice>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}
