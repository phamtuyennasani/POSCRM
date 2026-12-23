"use client";
import { formatDayKey } from "@/lib/format";
import { DateInput } from "@/components/admin/date-input";
import { useState } from "react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/field";
import { Modal, useCommand, vnd } from "@/components/inventory/common";
import { useBranchScope } from "@/lib/client/branch-scope";
import { foreignText } from "@/modules/extensions/currency";
import type { exchangeDesk } from "@/modules/extensions/exchange";
type Data = Awaited<ReturnType<typeof exchangeDesk>>;
export function Exchange({ day, rates, payments, intro }: Data & { intro: string }) {
  const [entry, edit] = useState<Partial<Data["rates"][number]>>();
  const { save, busy } = useCommand();
  const { place } = useBranchScope();
  return (
    <div className="space-y-5">
      <PageHeader
        crumbs={["Thực đơn", "Ngoại tệ"]}
        title="Ngoại tệ"
        description={intro}
        actions={
          <Button variant="primary" onClick={() => edit({})}>
            Thêm tỷ giá
          </Button>
        }
      />
      <Card>
        <CardHeader
          title="Lịch sử tỷ giá"
          description="Chỉ nhận ngoại tệ có tỷ giá trong ngày. Bản ghi mới nhất của ngày được dùng cho lần thu sau."
        />
        <div className="divide-y divide-line p-5">
          {!rates.length && "Chưa khai báo ngoại tệ."}
          {rates.map((r) => (
            <button
              key={r.id}
              onClick={() => edit(r)}
              className="flex w-full flex-wrap justify-between gap-2 py-3 text-left"
            >
              <strong>
                {r.code} · {formatDayKey(r.day)}
              </strong>
              <span>
                {Number(r.rate).toLocaleString("vi-VN", { maximumFractionDigits: 6 })} đ{" "}
                {r.active ? "" : "· Đã ngừng nhận"}
              </span>
            </button>
          ))}
        </div>
      </Card>
      <Card>
        <CardHeader
          title="Đối soát ngoại tệ"
          description="150 lần nhận gần nhất, giữ nguyên tỷ giá lúc thu."
        />
        <div className="divide-y divide-line p-5">
          {!payments.length && "Chưa nhận ngoại tệ."}
          {payments.map((p) => (
            <div key={p.id} className="flex flex-wrap justify-between gap-3 py-3 tabular-nums">
              <span>
                {formatDayKey(p.day)} · {p.order}
                <br />
                {foreignText(p.original, p.code)} × {p.rate}
              </span>
              <span className="text-right">
                {vnd(p.amount)}
                <br />
                Trả lại {vnd(p.change)}
              </span>
            </div>
          ))}
        </div>
      </Card>
      {entry && (
        <Modal
          title="Ghi tỷ giá"
          hint={place}
          close={() => edit(undefined)}
          busy={busy}
          submit={async (f) =>
            save(
              {
                code: f.get("code"),
                day: f.get("day"),
                rate: String(f.get("rate")).replace(",", "."),
                active: !!f.get("active"),
              },
              "/api/admin/ngoai-te",
            )
          }
        >
          <Field label="Mã tiền tệ">
            <Input name="code" maxLength={3} required placeholder="USD" defaultValue={entry.code} />
          </Field>
          <Field label="Ngày kinh doanh">
            <DateInput name="day" defaultValue={day} required />
          </Field>
          <Field label="Tỷ giá (đ)">
            <Input required inputMode="decimal" name="rate" defaultValue={entry.rate} />
          </Field>
          <label>
            <input type="checkbox" name="active" defaultChecked={entry.active ?? true} /> Nhận loại
            tiền này
          </label>
        </Modal>
      )}
    </div>
  );
}
