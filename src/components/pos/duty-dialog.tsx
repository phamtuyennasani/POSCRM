"use client";

import { useState } from "react";
import {
  ArrowRightLeft,
  Check,
  Search,
  ShieldCheck,
  UserRoundCheck,
  UsersRound,
} from "lucide-react";
import { enterWorkspace } from "@/components/auth/idle-lock";
import { Button, Spinner } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/field";
import { PinDots, PinPad } from "@/components/ui/pin-pad";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import { initials, matchesSearch } from "@/lib/text";
import { isValidPin, PIN_LENGTH } from "@/modules/auth/pin";
import { usePos } from "./pos-app";
import { useDeskData } from "./use-desk-data";

type Cashier = { id: string; name: string; username: string };
const url = "/api/pos/duty";

export default function DutyDialog({ close }: { close: () => void }) {
  const { me, shift } = usePos();
  const manager = me.dutyManager;
  const [revision, refresh] = useState(0);
  const result = useDeskData<{ cashiers: Cashier[] }>(url, revision);
  const [query, search] = useState("");
  const [pick, select] = useState<string>();
  const [confirm, setConfirm] = useState<{ next: Cashier | null }>();
  const [pin, type] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const list = result?.data?.cashiers.filter((c) => c.id !== me.id) ?? [];
  const visible = list.filter((c) => matchesSearch(c.name + " " + c.username, query));
  const selected =
    visible.find((c) => c.id === pick) ?? (list.length === 1 ? visible[0] : undefined);
  const action = !manager
    ? "Giao quầy"
    : confirm && !confirm.next
      ? "Trở lại điều hành"
      : "Đổi người trực";

  function choose(next: Cashier | null) {
    setError("");
    if (manager) setConfirm({ next });
    else void submit(next);
  }
  async function submit(next: Cashier | null) {
    if (busy || (manager && !isValidPin(pin))) return;
    setBusy(true);
    setError("");
    try {
      await apiFetch(url, {
        body: { currentCashierId: manager ? me.id : null, cashierId: next?.id ?? null },
        approval: manager && { userId: manager.id, pin },
      });
      enterWorkspace("/thu-ngan");
    } catch (err) {
      type("");
      setBusy(false);
      setError(errorMessage(err));
    }
  }

  if (confirm && manager) {
    const back = () => {
      setConfirm(undefined);
      type("");
      setError("");
    };
    return (
      <Dialog
        open
        size="sm"
        onClose={close}
        dismissable={!busy}
        title={action}
        description={
          confirm.next
            ? me.name + " bàn giao quầy cho " + confirm.next.name
            : manager.name + " nhận lại quầy từ " + me.name
        }
        footer={
          <>
            <Button disabled={busy} onClick={back}>
              Quay lại
            </Button>
            <Button
              variant="primary"
              disabled={!isValidPin(pin)}
              loading={busy}
              onClick={() => void submit(confirm.next)}
            >
              <ShieldCheck size={17} />
              Xác nhận
            </Button>
          </>
        }
      >
        <div className="flex flex-col items-center gap-4 py-1">
          <p className="text-center text-sm text-subtle">
            PIN Quản lý · <strong className="text-ink">{manager.name}</strong>
          </p>
          <PinDots length={PIN_LENGTH} filled={pin.length} error={!!error} />
          {error && (
            <p className="text-center text-sm text-danger-700" role="alert">
              {error}
            </p>
          )}
          <PinPad
            value={pin}
            onChange={(value) => {
              type(value);
              setError("");
            }}
            disabled={busy}
            onSubmit={() => void submit(confirm.next)}
          />
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      title="Thu ngân trực ca"
      onClose={close}
      dismissable={!busy}
      description={[shift.open?.name ?? "Chưa mở ca", "Quản lý " + (manager?.name ?? me.name)].join(
        " · ",
      )}
      footer={
        <>
          {manager ? (
            <Button variant="outline" disabled={busy} onClick={() => choose(null)}>
              <ShieldCheck size={16} />
              Trở lại điều hành
            </Button>
          ) : (
            <Button variant="ghost" disabled={busy} onClick={close}>
              Hủy
            </Button>
          )}
          {(!manager || list.length > 0) && (
            <Button
              variant="primary"
              loading={busy}
              disabled={!selected}
              onClick={() => selected && choose(selected)}
            >
              {manager ? <ArrowRightLeft size={16} /> : <UserRoundCheck size={17} />}
              {action}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {manager && (
          <div className="flex items-center gap-3 rounded-xl bg-brand-50 px-4 py-3 text-brand-900">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-700 text-sm font-bold text-white">
              {initials(me.name)}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-brand-700">Đang trực quầy</div>
              <strong className="block text-base">{me.name}</strong>
            </div>
            <UserRoundCheck size={20} className="shrink-0 text-brand-700" />
          </div>
        )}
        {!result ? (
          <p className="flex items-center gap-2 text-sm text-subtle" role="status">
            <Spinner /> Đang tải danh sách…
          </p>
        ) : result.error ? (
          <div
            className="flex items-center justify-between gap-3 text-sm text-danger-700"
            role="alert"
          >
            {result.error}
            <Button size="sm" onClick={() => refresh((n) => n + 1)}>
              Thử lại
            </Button>
          </div>
        ) : list.length ? (
          <div className="space-y-2">
            <p className="text-sm font-semibold">
              {manager ? "Bàn giao cho" : "Chọn người đứng quầy"}
            </p>
            {list.length > 5 && (
              <div className="relative">
                <Search size={17} className="absolute left-3 top-3 text-subtle" />
                <Input
                  aria-label="Tìm thu ngân"
                  className="pl-10"
                  placeholder="Tìm tên hoặc tài khoản"
                  value={query}
                  onChange={(e) => {
                    search(e.target.value);
                    select(undefined);
                  }}
                />
              </div>
            )}
            <div className="thin-scroll max-h-[min(35dvh,320px)] space-y-2 overflow-y-auto">
              {visible.map((c) => {
                const active = c.id === selected?.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      select(c.id);
                      setError("");
                    }}
                    disabled={busy}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left",
                      active ? "border-brand-600 bg-brand-50" : "border-line hover:bg-soft",
                    )}
                  >
                    <span
                      className={cn(
                        "grid size-10 shrink-0 place-items-center rounded-full text-sm font-semibold",
                        active ? "bg-brand-700 text-white" : "bg-sunk text-ink-2",
                      )}
                      aria-hidden
                    >
                      {initials(c.name)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <strong className="block text-[15px]">{c.name}</strong>
                      <span className="block text-[13px] text-subtle">@{c.username}</span>
                    </span>
                    {active && <Check size={20} className="shrink-0 text-brand-700" aria-hidden />}
                  </button>
                );
              })}
              {!visible.length && (
                <p className="p-2 text-sm text-subtle">Không tìm thấy thu ngân.</p>
              )}
            </div>
          </div>
        ) : (
          !manager && (
            <div className="flex gap-3 rounded-xl bg-soft p-4 text-sm">
              <UsersRound size={21} className="shrink-0 text-subtle" />
              <div>
                <strong>Chưa có thu ngân có thể nhận quầy</strong>
                <p className="mt-1 text-subtle">
                  Kiểm tra tài khoản Thu ngân, quyền bán hàng và giờ làm tại chi nhánh này.
                </p>
              </div>
            </div>
          )
        )}
        <p className="flex gap-2.5 text-[13px] leading-5 text-subtle">
          <ShieldCheck className="mt-0.5 shrink-0 text-brand-700" size={17} />
          {manager
            ? "Đổi người trực hoặc trở lại điều hành cần PIN của " + manager.name + "."
            : "POS sẽ dùng quyền Thu ngân và ghi tên người trực trên hóa đơn. Cần PIN của bạn để đổi người hoặc trở lại điều hành."}
        </p>
        {error && (
          <p className="text-sm text-danger-700" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
