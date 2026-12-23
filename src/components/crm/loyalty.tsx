"use client";
import { useState } from "react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Empty } from "@/components/ui/card";
import { Field, Input, Switch } from "@/components/ui/field";
import { Dialog } from "@/components/ui/dialog";
import { formatMoney as fmt, formatDayKey } from "@/lib/format";
import { useBranchScope, useUnsaved } from "@/lib/client/branch-scope";
import { Grid, Num, Tag, useSave, type Dashboard } from "./common";

type Tier = Pick<Dashboard["tiers"][number], "name" | "threshold" | "discountBp" | "benefit"> & {
  id?: string;
};
export function Loyalty({ data }: { data: Dashboard }) {
  const [rules, set] = useState(data.rules),
    [tier, edit] = useState<Tier | null>(null);
  const { busy, save } = useSave();
  const { place } = useBranchScope();
  // Đổi chi nhánh khi quy tắc còn sửa dở thì hỏi trước
  useUnsaved(JSON.stringify(rules) !== JSON.stringify(data.rules));
  return (
    <div className="grid gap-[18px]">
      <PageHeader
        crumbs={["Khách hàng", "Tích điểm, hạng"]}
        title="Tích điểm, hạng"
        description="Mỗi lần cộng, trừ điểm đều có chứng từ"
        actions={
          <Button
            variant="primary"
            loading={busy}
            onClick={() => save({ action: "policy", data: rules })}
          >
            Lưu
          </Button>
        }
      />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Card className="grid gap-5 p-5">
          <h2 className="text-[17px] font-bold">Quy tắc điểm</h2>
          <Switch
            text="Bật tích và đổi điểm"
            checked={rules.enabled}
            onChange={(v) => set({ ...rules, enabled: v })}
          />
          <div className="grid grid-cols-2 gap-4">
            <Num
              label="Số đồng để tích 1 điểm"
              min={1}
              value={rules.earnEvery}
              set={(v) => set({ ...rules, earnEvery: v })}
            />
            <Num
              label="Đổi 1 điểm lấy (đ)"
              min={1}
              value={rules.redeemValue}
              set={(v) => set({ ...rules, redeemValue: v })}
            />
            <Num
              label="Số điểm dùng tối thiểu"
              value={rules.minPoints}
              set={(v) => set({ ...rules, minPoints: v })}
            />
            <Num
              label="Tối đa (% giá trị đơn)"
              min={1}
              max={100}
              value={rules.maxPercent}
              set={(v) => set({ ...rules, maxPercent: v })}
            />
          </div>
          <Switch
            text="Tích điểm cho đơn có giảm giá"
            checked={rules.earnDiscount}
            onChange={(v) => set({ ...rules, earnDiscount: v })}
          />
          <Switch
            text="Tích điểm cho đơn trả bằng điểm"
            checked={rules.earnRedeemed}
            onChange={(v) => set({ ...rules, earnRedeemed: v })}
          />
          <Switch text="Tự trừ điểm khi hoàn tiền" checked disabled onChange={() => {}} />
          <p className="text-[13px] text-muted">
            Tính trên phần khách thực trả, sau giảm giá và trừ phần thanh toán bằng điểm
            {data.wallet.debt ? " hoặc ghi nợ" : ""}.
          </p>
          {data.wallet.debt && (
            <div className="border-t border-line pt-4">
              <Switch
                text="Cho phép ghi nợ"
                checked={rules.debtEnabled}
                onChange={(v) => set({ ...rules, debtEnabled: v })}
              />
              <p className="mt-2 text-[13px] text-muted">
                Đặt hạn mức cho từng khách trong hồ sơ. Hạn mức bằng 0 sẽ chặn ghi nợ.
              </p>
            </div>
          )}
        </Card>
        <div className="grid min-w-0 grid-cols-1 gap-4">
          <Card>
            <CardHeader
              title="Hạng thành viên"
              actions={
                <Button
                  onClick={() => edit({ name: "", threshold: 0, discountBp: 0, benefit: "" })}
                >
                  + Hạng
                </Button>
              }
            />
            <div className="p-4">
              <Grid numeric={[1, 3]} labels={["Hạng", "Chi từ", "Ưu đãi", "Số khách", ""]}>
                {data.tiers.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <Tag dark={!!t.discountBp}>{t.name}</Tag>
                    </td>
                    <td>{fmt(t.threshold)}đ</td>
                    <td>
                      Giảm {t.discountBp / 100}% {t.benefit}
                    </td>
                    <td>{data.customers.filter((c) => c.tier?.id === t.id).length}</td>
                    <td>
                      <Button size="sm" variant="ghost" onClick={() => edit(t)}>
                        Sửa
                      </Button>
                    </td>
                  </tr>
                ))}
              </Grid>
              {!data.tiers.length && <Empty title="Chưa có hạng thành viên" />}
              <p className="mt-3 rounded-xl border border-gold-100 bg-gold-50 p-3 text-[13px] text-gold-900">
                Hạng dựa trên tổng chi sau hoàn trong 12 tháng gần nhất. Mức giảm của hạng tự áp
                dụng khi gắn khách vào đơn.
              </p>
            </div>
          </Card>
          <Card>
            <CardHeader
              title="Điều chỉnh điểm bằng tay"
              description="Mở hồ sơ khách để điều chỉnh điểm. Cần quyền quản lý khách hàng và lý do."
            />
            <div className="p-4">
              <Grid numeric={[2]} labels={["Ngày", "Khách", "Điều chỉnh", "Lý do", "Người làm"]}>
                {data.manual.map((m) => (
                  <tr key={m.id}>
                    <td>{formatDayKey(m.day)}</td>
                    <td>{m.name}</td>
                    <td>{fmt(m.amount)}</td>
                    <td>{m.reason}</td>
                    <td>{m.by}</td>
                  </tr>
                ))}
              </Grid>
              {!data.manual.length && <Empty title="Chưa có điều chỉnh" />}
            </div>
          </Card>
        </div>
      </div>
      {tier && (
        <Dialog
          open
          title={tier.id ? "Sửa hạng" : "Thêm hạng"}
          description={place}
          onClose={() => edit(null)}
          footer={
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                if (await save({ action: "tier", data: tier })) edit(null);
              }}
            >
              Lưu hạng
            </Button>
          }
        >
          <div className="grid gap-3">
            <Field label="Tên hạng">
              <Input value={tier.name} onChange={(e) => edit({ ...tier, name: e.target.value })} />
            </Field>
            <Num
              label="Chi tiêu 12 tháng từ (đ)"
              value={tier.threshold}
              set={(v) => edit({ ...tier, threshold: v })}
            />
            <Num
              label="Giảm theo hạng (%)"
              value={tier.discountBp / 100}
              max={100}
              set={(v) => edit({ ...tier, discountBp: Math.round(v * 100) })}
            />
            <Field label="Ưu đãi khác do nhân viên thực hiện">
              <Input
                value={tier.benefit}
                onChange={(e) => edit({ ...tier, benefit: e.target.value })}
              />
            </Field>
          </div>
        </Dialog>
      )}
    </div>
  );
}
