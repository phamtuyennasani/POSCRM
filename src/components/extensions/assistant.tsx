"use client";
import { chipClass } from "@/components/ui/tabs";
import { DateInput } from "@/components/admin/date-input";
import { useState } from "react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/field";
import { vnd } from "@/components/inventory/common";
import { useRouter } from "next/navigation";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi } from "@/lib/client/branch-scope";
import { newKey } from "@/lib/client/key";
import { toast } from "@/components/ui/toast";
import type { assistantDesk, Snapshot } from "@/modules/extensions/assistant";
const path = "/api/admin/tro-ly";
function Answer({ data: s }: { data: Snapshot }) {
  const max = Math.max(1, ...s.rows.map((r) => Math.abs(r.value)));
  return (
    <Card>
      <CardHeader
        title={s.label}
        description={s.from + " – " + s.to}
        actions={
          <strong className="text-xl text-brand-800">
            {s.total.toLocaleString("vi-VN")} {s.unit}
          </strong>
        }
      />
      <div className="max-h-96 overflow-auto p-5">
        {!s.rows.length ? (
          "Chưa có dữ liệu trong kỳ."
        ) : (
          <table className="w-full text-left">
            <tbody>
              {s.rows.map((r, i) => (
                <tr key={i} className="border-t border-line">
                  <th className="w-1/3 py-2 pr-3 font-medium">{r.label}</th>
                  <td className="w-1/3">
                    <div className="rounded-md bg-sunk">
                      <div
                        className={
                          "h-3 rounded-md " + (r.value < 0 ? "bg-danger-700" : "bg-brand-700")
                        }
                        style={{ width: (100 * Math.abs(r.value)) / max + "%" }}
                      />
                    </div>
                  </td>
                  <td className="py-2 text-right tabular-nums">
                    {r.value.toLocaleString("vi-VN")} {s.unit}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Card>
  );
}
export function Assistant({
  day,
  config,
  cost,
  queries,
  warning,
  last,
}: Awaited<ReturnType<typeof assistantDesk>>) {
  const [text, type] = useState(""),
    [result, show] = useState<Snapshot>(),
    [busy, wait] = useState(false);
  const router = useRouter();
  const apiFetch = useBranchApi();
  async function submit(data: FormData, settings = false) {
    wait(true);
    try {
      const f = Object.fromEntries(data);
      if (settings) {
        await apiFetch(path, {
          method: "PUT",
          body: { frequency: f.frequency, budget: Number(f.budget), hour: Number(f.hour) },
          idempotencyKey: newKey("schedule"),
        });
        toast.success("Đã lưu lịch");
      } else show(await apiFetch<Snapshot>(path, { body: { text, from: f.from, to: f.to } }));
      router.refresh();
    } catch (e) {
      toast.error("Chưa xử lý được", errorMessage(e));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="space-y-5">
      <PageHeader
        crumbs={["Báo cáo", "Trợ lý số liệu"]}
        title="Trợ lý số liệu"
        description="Tra cứu tại máy theo từ khóa. Nếu câu hỏi có khoảng thời gian, hệ thống ưu tiên khoảng đó."
      />
      <div className="grid items-start gap-5 xl:grid-cols-[1fr_330px]">
        <div className="space-y-4">
          <Card className="p-5">
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void submit(new FormData(e.currentTarget));
              }}
            >
              <div className="grid grid-cols-2 gap-3">
                <Field label="Từ ngày">
                  <DateInput name="from" defaultValue={day} required />
                </Field>
                <Field label="Đến ngày">
                  <DateInput name="to" defaultValue={day} required />
                </Field>
              </div>
              <Field label="Bạn muốn xem số liệu nào?">
                <Input
                  placeholder="Doanh thu 7 ngày qua"
                  maxLength={240}
                  required
                  value={text}
                  onChange={(e) => type(e.target.value)}
                />
              </Field>
              <div className="flex flex-wrap gap-2">
                {[
                  "Doanh thu",
                  "Món bán chạy",
                  "Lượt khách",
                  "Số hóa đơn",
                  "Hoàn tiền",
                  "Giá trị tồn kho",
                ].map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={chipClass(text === t)}
                    onClick={() => type(t)}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <Button type="submit" variant="primary" loading={busy}>
                Xem câu trả lời
              </Button>
            </form>
          </Card>
          {result && <Answer data={result} />}
          {last && <Answer data={last} />}
        </div>
        <Card className="p-5">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void submit(new FormData(e.currentTarget), true);
            }}
          >
            <h2 className="font-bold">Báo cáo doanh thu định kỳ</h2>
            <Field label="Lịch báo cáo tại máy">
              <Select name="frequency" defaultValue={config.frequency}>
                <option value="off">Tắt</option>
                <option value="daily">Hằng ngày · ngày bán trước</option>
                <option value="weekly">Thứ hai · tuần trước</option>
              </Select>
            </Field>
            <Field label="Giờ tạo báo cáo (0–23)">
              <Input
                type="number"
                name="hour"
                defaultValue={config.hour}
                min={0}
                max={23}
                required
              />
            </Field>
            <Field label="Hạn mức chi phí tháng (đ)">
              <Input type="number" name="budget" min={0} defaultValue={config.budget} required />
            </Field>
            <p className="text-sm text-subtle">
              {queries} lượt hỏi · {vnd(cost)}. Chế độ cục bộ không phát sinh phí.
            </p>
            {warning && <b>Đã dùng từ 80% hạn mức.</b>}
            <Button type="submit" disabled={busy}>
              Lưu lịch
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
