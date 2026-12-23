"use client";
import { Grid } from "@/components/admin/data-table";
import { useConfirm } from "@/components/ui/confirm";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Switch } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { PercentInput } from "@/components/ui/percent-input";
import { toast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi, useBranchScope } from "@/lib/client/branch-scope";
import { formatMoney } from "@/lib/format";
import type { ChannelView } from "@/modules/price-lists/shared";

type Draft = Omit<ChannelView, "id" | "kind"> & { id?: string };

const pct = (bp: number) => `${String(bp / 100).replace(".", ",")}%`;

// Kênh bán (2.6.1): Tại quán, Mang về có sẵn; app giao đồ ăn khai thêm, kèm chiết khấu và phí.
export function ChannelsCard({
  channels,
  onSaved,
}: {
  channels: ChannelView[];
  onSaved: () => Promise<void>;
}) {
  const ask = useConfirm();
  const apiFetch = useBranchApi();
  const { place } = useBranchScope();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<unknown>, ok: string, fail: string) {
    setBusy(true);
    try {
      await action();
      toast.success(ok);
      setDraft(null);
      await onSaved();
    } catch (e) {
      toast.error(fail, errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const save = () =>
    run(
      () =>
        apiFetch(draft!.id ? `/api/admin/channels/${draft!.id}` : "/api/admin/channels", {
          method: draft!.id ? "PUT" : "POST",
          body: {
            name: draft!.name,
            commissionBp: draft!.commissionBp,
            feePerOrder: draft!.feePerOrder,
            active: draft!.active,
          },
        }),
      "Đã lưu kênh bán",
      "Chưa lưu được kênh bán",
    );

  return (
    <Card className="pb-2">
      <CardHeader
        title="Kênh bán"
        description="Chiết khấu và phí app thu trên mỗi đơn. Sửa thì chỉ áp dụng cho đơn nhập sau."
        actions={
          <Button
            onClick={() =>
              setDraft({ name: "", commissionBp: 0, feePerOrder: 0, active: true, system: false })
            }
          >
            + Thêm kênh
          </Button>
        }
      />
      <div className="mt-2 px-5">
        <Grid labels={["Kênh", "Chiết khấu", "Phí mỗi đơn"]} numeric={[1, 2]}>
          {channels.map((c) => (
            <tr key={c.id} className="border-b border-line-soft last:border-0">
              <td>
                <button
                  type="button"
                  className="text-left font-semibold text-brand-700 hover:underline"
                  onClick={() => setDraft({ ...c })}
                >
                  {c.name}
                </button>
                {!c.active ? <Badge className="ml-1.5">Ngừng</Badge> : null}
              </td>
              <td className="num text-right">{c.kind === "APP" ? pct(c.commissionBp) : "–"}</td>
              <td className="num py-2.5 text-right">
                {c.kind === "APP" && c.feePerOrder ? `${formatMoney(c.feePerOrder)}đ` : "–"}
              </td>
            </tr>
          ))}
        </Grid>
      </div>
      <Dialog
        open={!!draft}
        onClose={() => setDraft(null)}
        size="md"
        title={draft?.id ? `Sửa kênh "${draft.name}"` : "Thêm kênh bán"}
        description={
          (place ? place + ". " : "") +
          (draft?.system
            ? "Kênh có sẵn, chỉ đổi được tên"
            : "Ví dụ GrabFood, ShopeeFood. Lấy mức chiết khấu và phí trong hợp đồng với app.")
        }
        footer={
          <>
            {draft?.id && !draft.system ? (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={async () => {
                  if (
                    await ask({
                      title: "Xóa kênh bán?",
                      message: `Xóa kênh “${draft.name}” khỏi danh sách kênh bán.`,
                      action: "Xóa kênh",
                      danger: true,
                    })
                  )
                    void run(
                      () => apiFetch(`/api/admin/channels/${draft.id}`, { method: "DELETE" }),
                      "Đã xóa kênh bán",
                      "Không xóa được kênh bán",
                    );
                }}
              >
                Xóa kênh
              </Button>
            ) : null}
            <Button
              variant="primary"
              loading={busy}
              disabled={!draft?.name.trim()}
              onClick={() => void save()}
            >
              Lưu
            </Button>
          </>
        }
      >
        {draft ? (
          <div className="flex flex-col gap-4">
            <Field label="Tên kênh" required>
              <Input
                data-autofocus
                value={draft.name}
                maxLength={100}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </Field>
            {!draft.system ? (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Chiết khấu" hint="Phần trăm app giữ trên tiền hàng">
                    <PercentInput
                      value={draft.commissionBp}
                      onChange={(v) => setDraft({ ...draft, commissionBp: v })}
                    />
                  </Field>
                  <Field label="Phí mỗi đơn" hint="Để trống nếu không có">
                    <MoneyInput
                      value={draft.feePerOrder || null}
                      onChange={(v) => setDraft({ ...draft, feePerOrder: v ?? 0 })}
                    />
                  </Field>
                </div>
                <Switch
                  checked={draft.active}
                  onChange={(v) => setDraft({ ...draft, active: v })}
                  text="Đang dùng"
                />
              </>
            ) : null}
          </div>
        ) : null}
      </Dialog>
    </Card>
  );
}
