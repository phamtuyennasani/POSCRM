"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Notice } from "@/components/ui/card";
import { Field, Select, Switch } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi } from "@/lib/client/branch-scope";
import { GATEWAYS } from "@/modules/payments/gateway-names";
import type { GatewaySettings } from "@/modules/payments/gateways";
import { GatewayDialog, NoDomain, when, type Row } from "./gateway-dialog";

const accountText = (b: Row["bank"]) =>
  b ? [b.bankName, b.accountNo, b.accountName].filter(Boolean).join(" · ") : "";

// Cổng báo tiền về (5.6.7, 5.6.9): bật tắt Pay2S và SePay, tài khoản và khóa theo từng chi nhánh.
export function GatewayCard({
  data,
  error,
  reload,
}: {
  data: GatewaySettings | null;
  error: string | null;
  reload: () => void;
}) {
  const apiFetch = useBranchApi();
  const [edit, setEdit] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);

  async function change(body: object, done: string) {
    setBusy(true);
    try {
      await apiFetch("/api/admin/gateways", { method: "PATCH", body });
      toast.success(done);
      reload();
    } catch (e) {
      toast.error("Chưa lưu được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const on = data?.gateways.filter((g) => g.enabled) ?? [];
  const twoAccounts =
    on.length > 1 &&
    on.some(
      (g) => g.bank?.accountNo !== on[0].bank?.accountNo || g.bank?.bankBin !== on[0].bank?.bankBin,
    );

  return (
    <Card className="pb-5">
      <CardHeader
        title="Cổng báo tiền về"
        description="Khách chuyển khoản xong, màn thu ngân tự báo. Bật một cổng là đủ dùng. Cài riêng cho từng chi nhánh, sửa xong lưu ngay."
      />
      <div className="mt-4 flex flex-col gap-3 px-5 text-sm">
        {error ? <Notice tone="red">{error}</Notice> : null}
        {data?.gateways.map((g) => {
          const name = GATEWAYS[g.id];
          return (
            <section
              key={g.id}
              aria-label={name}
              className="flex items-start gap-3 rounded-card border border-line px-4 py-3"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <h3 className="font-bold">{name}</h3>
                {g.ready ? (
                  <>
                    <p className="num">{accountText(g.bank)}</p>
                    <p className="text-xs text-subtle">
                      {g.lastAt
                        ? `Tin gần nhất: ${when(g.lastAt)}.`
                        : `Chưa nhận được tin nào từ ${name}.`}{" "}
                      {g.lastNote ? `${g.lastNote}.` : ""}
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-subtle">
                    Chưa cài. Cần tài khoản ngân hàng đã nối với {name} và khóa lấy từ {name}.
                  </p>
                )}
                <div className="mt-1">
                  <Button size="sm" onClick={() => setEdit(g)} data-testid={`cai-${g.id}`}>
                    {g.ready ? "Sửa tài khoản, khóa" : `Cài ${name}`}
                  </Button>
                </div>
              </div>
              <Switch
                checked={g.enabled}
                disabled={busy}
                label={`Bật ${name}`}
                onChange={(enabled) =>
                  enabled && !g.ready
                    ? setEdit(g)
                    : void change(
                        { provider: g.id, enabled },
                        enabled ? `Đã bật ${name}` : `Đã tắt ${name}`,
                      )
                }
              />
            </section>
          );
        })}

        {data && !on.length ? (
          <p className="text-subtle">
            Đang tắt cả hai: mã VietQR vẫn dùng tài khoản ở dòng Chuyển khoản, thu ngân tự xem tiền
            về rồi bấm “Đã nhận tiền”.
          </p>
        ) : null}
        {data && on.length ? (
          <>
            {twoAccounts ? (
              <Field
                label="Mã QR dùng tài khoản"
                hint="Hai cổng đang nối hai tài khoản khác nhau, khách chỉ quét được một."
              >
                <Select
                  value={data.qr ?? ""}
                  disabled={busy}
                  onChange={(e) =>
                    void change({ qr: e.target.value }, "Đã đổi tài khoản trên mã QR")
                  }
                >
                  {on.map((g) => (
                    <option key={g.id} value={g.id}>
                      {GATEWAYS[g.id]} · {accountText(g.bank)}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : on.length > 1 ? (
              <p className="text-xs text-subtle">
                Hai cổng cùng theo dõi một tài khoản. Mỗi lần khách chuyển chỉ ghi một khoản, dù cả
                hai cùng báo.
              </p>
            ) : null}
            <div className="flex flex-col gap-2">
              <Switch
                checked={data.autoPay}
                disabled={busy}
                onChange={(autoPay) =>
                  void change(
                    { autoPay },
                    autoPay ? "Đã bật tự ghi thu" : "Đã tắt tự ghi thu, tiền về chờ thu ngân bấm",
                  )
                }
                text="Tự ghi thu và hoàn tất đơn khi tiền về khớp đủ"
              />
              <p className="text-xs text-subtle">
                Tắt thì màn thu ngân vẫn báo tiền về nhưng chờ người bấm. Thiếu tiền, thừa tiền, sai
                nội dung, đơn đã đóng thì luôn chờ người xử lý.
              </p>
            </div>
            {!on[0].webhook ? <NoDomain /> : null}
            {!data.methodActive ? (
              <Notice>
                Hình thức “Chuyển khoản” đang tắt nên thu ngân chưa thấy mã QR. Bật lại ở bảng Hình
                thức thanh toán.
              </Notice>
            ) : null}
          </>
        ) : null}
      </div>
      {edit && data ? (
        <GatewayDialog
          row={edit}
          sample={data.sample}
          onClose={() => setEdit(null)}
          onSaved={reload}
        />
      ) : null}
    </Card>
  );
}
