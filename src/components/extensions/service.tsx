"use client";
import { useState } from "react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/field";
import { Modal, useCommand, vnd } from "@/components/inventory/common";
import type { serviceDesk } from "@/modules/extensions/service";
import { serviceConfig } from "@/modules/extensions/time";
type Desk = Awaited<ReturnType<typeof serviceDesk>>;
type Product = Desk["products"][number];
const time = (at: number) =>
  String(Math.floor(at / 60)).padStart(2, "0") + ":" + String(at % 60).padStart(2, "0");
export function ServiceDesk({ groups, products, sales }: Desk) {
  const [selected, pick] = useState<Product | "TIMED" | "BUFFET_TICKET" | null>(null);
  const { save, busy } = useCommand();
  const item = typeof selected === "object" ? selected : null;
  const buffet = (item?.kind ?? selected) === "BUFFET_TICKET";
  const combo = item?.kind === "COMBO";
  const policy = item?.serviceConfig ? serviceConfig.parse(item.serviceConfig) : null;
  const timer = policy?.kind === "TIMED" ? policy : null;
  const ticket = policy?.kind === "BUFFET_TICKET" ? policy : null;
  const [bands, setBands] = useState<{ at: number; hourly: number }[]>([]);
  function open(p: NonNullable<typeof selected>) {
    pick(p);
    const c =
      typeof p === "object" && p.serviceConfig ? serviceConfig.parse(p.serviceConfig) : null;
    setBands(c?.kind === "TIMED" ? c.bands : []);
  }
  return (
    <div className="space-y-5">
      <PageHeader
        title="Tính giờ và buffet"
        crumbs={["Thực đơn"]}
        description="Mỗi phiên giữ nguyên giá và giới hạn từ lúc bán."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => open("BUFFET_TICKET")}>Tạo vé buffet</Button>
            <Button variant="primary" onClick={() => open("TIMED")}>
              Tạo dịch vụ tính giờ
            </Button>
          </div>
        }
      />
      <Card>
        <CardHeader
          title="Dịch vụ và combo"
          description="Chọn một combo để thêm thời gian miễn phí và giá giờ vượt."
        />
        <div className="divide-y divide-line p-5">
          {!products.length && (
            <p>Chưa có dịch vụ. Hãy tạo dịch vụ đầu tiên từ thực đơn của quán.</p>
          )}
          {products.map((p) => {
            const c = p.serviceConfig ? serviceConfig.parse(p.serviceConfig) : null;
            return (
              <button
                key={p.id}
                className="flex w-full flex-wrap items-center justify-between gap-2 py-4 text-left hover:text-brand-800"
                onClick={() => open(p)}
              >
                <div>
                  <strong>
                    {p.name}
                    {!p.active && " · Ngừng bán"}
                  </strong>
                  <div className="text-sm text-subtle">
                    {!c
                      ? "Combo chưa tính giờ"
                      : c.kind === "TIMED"
                        ? vnd(c.hourly) +
                          "/giờ · khối " +
                          c.block +
                          " phút · tặng " +
                          c.free +
                          " phút"
                        : c.minutes + " phút · " + c.limits.length + " nhóm món"}
                  </div>
                </div>
                <span>
                  {vnd(p.price)} · {p.kind === "BUFFET_TICKET" ? "Mỗi khách" : "Giá mở phiên"}
                </span>
              </button>
            );
          })}
        </div>
      </Card>
      {sales && (
        <Card>
          <CardHeader
            title="Hiệu quả buffet"
            description="100 vé gần nhất đã thanh toán. Lãi gộp trừ giá vốn đã ghi sổ, phân bổ giảm giá đơn theo doanh số và trừ tiền hoàn của vé."
          />
          <div className="overflow-x-auto p-5">
            {!sales.length ? (
              "Chưa có vé đã thu tiền."
            ) : (
              <table className="w-full whitespace-nowrap text-left text-sm">
                <thead>
                  <tr>
                    {["Ngày · Đơn", "Vé", "Khách", "Suất", "Suất/khách", "Tiền vé", "Lãi gộp"].map(
                      (h) => (
                        <th className="p-2" key={h}>
                          {h}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {sales.map((r) => (
                    <tr key={r.id} className="border-t border-line">
                      {[
                        r.day + " · " + r.code,
                        r.name,
                        r.seats,
                        r.portions,
                        (r.portions / r.seats).toFixed(1),
                        vnd(r.sale),
                        r.profit == null ? "Chưa có giá vốn" : vnd(r.profit),
                      ].map((v, i) => (
                        <td key={i} className="p-2 tabular-nums">
                          {v}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </Card>
      )}
      {selected && (
        <Modal
          busy={busy}
          close={() => pick(null)}
          title={buffet ? "Vé buffet" : combo ? "Cấu hình combo tính giờ" : "Dịch vụ tính giờ"}
          submit={async (f) =>
            save(
              {
                id: item?.id,
                name: combo ? item.name : f.get("name"),
                price: combo ? item.price : Number(f.get("price")),
                categoryId: combo ? item.categoryId : f.get("categoryId"),
                active: !!f.get("active"),
                config: buffet
                  ? {
                      kind: "BUFFET_TICKET",
                      minutes: Number(f.get("minutes")),
                      limits: groups
                        .map((g) => ({ categoryId: g.id, limit: Number(f.get(g.id)) }))
                        .filter((g) => g.limit > 0),
                    }
                  : {
                      kind: "TIMED",
                      hourly: Number(f.get("hourly")),
                      block: Number(f.get("block")),
                      free: Number(f.get("free")),
                      bands,
                    },
              },
              "/api/admin/dich-vu",
            )
          }
        >
          {combo ? (
            <strong>
              {item.name} · {vnd(item.price)}
            </strong>
          ) : (
            <>
              <Field label="Tên hiển thị">
                <Input name="name" defaultValue={item?.name} required maxLength={125} />
              </Field>
              <Field label="Nhóm trên POS">
                <Select name="categoryId" required defaultValue={item?.categoryId}>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={buffet ? "Giá mỗi khách (đ)" : "Giá mở phiên (đ)"}>
                <Input
                  type="number"
                  required
                  min={0}
                  name="price"
                  defaultValue={item?.price ?? 0}
                />
              </Field>
              <label>
                <input type="checkbox" name="active" defaultChecked={item?.active ?? true} /> Đang
                bán
              </label>
            </>
          )}
          {buffet ? (
            <>
              <Field label="Thời gian dùng vé (phút)">
                <Input
                  name="minutes"
                  type="number"
                  required
                  min={1}
                  max={1440}
                  defaultValue={ticket?.minutes ?? 90}
                />
              </Field>
              <p className="text-sm text-subtle">
                Số phần tối đa cho cả bàn mỗi lượt. Để trống nhóm ngoài vé.
              </p>
              {groups.map((g) => (
                <label key={g.id} className="grid grid-cols-[1fr_100px] items-center gap-2">
                  {g.name}
                  <Input
                    name={g.id}
                    type="number"
                    min={0}
                    max={500}
                    defaultValue={ticket?.limits.find((l) => l.categoryId === g.id)?.limit}
                  />
                </label>
              ))}
            </>
          ) : (
            <>
              <Field label="Đơn giá mỗi giờ từ 00 giờ (đ)">
                <Input required type="number" min={0} name="hourly" defaultValue={timer?.hourly} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Khối làm tròn (phút)">
                  <Input
                    required
                    type="number"
                    min={1}
                    max={1440}
                    name="block"
                    defaultValue={timer?.block ?? 15}
                  />
                </Field>
                <Field label="Miễn phí (phút)">
                  <Input
                    required
                    type="number"
                    min={0}
                    name="free"
                    defaultValue={timer?.free ?? 0}
                  />
                </Field>
              </div>
              {bands.map((b, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Input
                    aria-label="Từ giờ"
                    type="time"
                    required
                    value={time(b.at)}
                    onChange={(e) => {
                      const [h, m] = e.target.value.split(":").map(Number);
                      setBands(bands.map((x, j) => (j === i ? { ...x, at: h * 60 + m } : x)));
                    }}
                  />
                  <Input
                    aria-label="Đơn giá mỗi giờ"
                    type="number"
                    min={0}
                    required
                    value={b.hourly}
                    onChange={(e) =>
                      setBands(
                        bands.map((x, j) =>
                          j === i ? { ...x, hourly: Number(e.target.value) } : x,
                        ),
                      )
                    }
                  />
                  <Button onClick={() => setBands(bands.filter((_, j) => i !== j))}>Xóa</Button>
                </div>
              ))}
              <Button onClick={() => setBands([...bands, { at: 1080, hourly: 0 }])}>
                Thêm khung giờ
              </Button>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
