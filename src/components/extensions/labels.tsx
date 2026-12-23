"use client";
import { useState } from "react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/field";
import { useCommand, vnd } from "@/components/inventory/common";
import type { labelDesk } from "@/modules/extensions/labels";
import { bars, encodeLabel, valid } from "@/modules/extensions/barcode";
import { mulRatio } from "@/lib/money";
type Data = Awaited<ReturnType<typeof labelDesk>>;
export function Labels({ formats, stock, paper, sample }: Data) {
  const { save, busy } = useCommand();
  const [prefix, choose] = useState(formats[0]?.layout.prefix ?? "");
  const form = formats.find((f) => f.layout.prefix === prefix);
  const layout = form?.layout ?? sample;
  const products = stock.filter((p) => p.byWeight || valid(p.barcode ?? ""));
  const [id, pick] = useState("");
  const [grams, count] = useState(1350);
  const p = products.find((i) => i.id === id);
  const code = p
    ? p.byWeight
      ? encodeLabel(layout, p.barcode || p.code, grams)
      : (p.barcode ?? "")
    : encodeLabel(layout, "12345".slice(-layout.digits), grams);
  const fields = {
    product: "Vị trí mã món",
    digits: "Độ dài mã món",
    weight: "Vị trí khối lượng",
    length: "Độ dài khối lượng",
  } as const;
  return (
    <div className="space-y-5">
      <PageHeader
        crumbs={["Thực đơn", "Tem cân và đóng gói"]}
        title="Tem cân và đóng gói"
        description="Tem EAN-13 dùng khối lượng theo gam. Quét vào ô tìm kiếm món, nhấn Enter để thêm."
      />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="space-y-4 p-5">
          <Field label="Mẫu tem">
            <Select value={prefix} onChange={(e) => choose(e.target.value)}>
              <option value="">Tạo mẫu mới</option>
              {formats.map((f) => (
                <option key={f.layout.prefix} value={f.layout.prefix}>
                  Tiền tố {f.layout.prefix}
                  {!f.active && " · Tắt"}
                </option>
              ))}
            </Select>
          </Field>
          <form
            key={prefix}
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              if (
                await save(
                  {
                    active: !!f.get("active"),
                    layout: {
                      prefix: f.get("prefix"),
                      ...Object.fromEntries(Object.keys(fields).map((k) => [k, Number(f.get(k))])),
                    },
                    paper: { width: Number(f.get("width")), height: Number(f.get("height")) },
                  },
                  "/api/admin/tem-can",
                )
              )
                choose(String(f.get("prefix")));
            }}
          >
            <Field label="Tiền tố">
              <Input
                name="prefix"
                inputMode="numeric"
                defaultValue={layout.prefix}
                required
                readOnly={!!form}
              />
            </Field>
            <p className="text-sm text-subtle">Đếm từ 1 đến 12, chữ số thứ 13 dùng để kiểm tra.</p>
            <div className="grid grid-cols-2 gap-3">
              {(Object.keys(fields) as (keyof typeof fields)[]).map((k) => (
                <Field key={k} label={fields[k]}>
                  <Input
                    type="number"
                    required
                    min={1}
                    max={12}
                    defaultValue={layout[k]}
                    name={k}
                  />
                </Field>
              ))}
              <Field label="Rộng (mm)">
                <Input
                  type="number"
                  required
                  min={38}
                  max={120}
                  defaultValue={paper.width}
                  name="width"
                />
              </Field>
              <Field label="Cao (mm)">
                <Input
                  type="number"
                  required
                  min={30}
                  max={150}
                  defaultValue={paper.height}
                  name="height"
                />
              </Field>
            </div>
            <label>
              <input name="active" type="checkbox" defaultChecked={form?.active ?? true} /> Nhận tem
              ở POS
            </label>
            <Button type="submit" variant="primary" loading={busy}>
              Lưu cấu hình
            </Button>
          </form>
        </Card>
        <Card>
          <CardHeader
            title="Bản in theo mẫu đã lưu"
            description="Món bán theo kg cần mã vạch ngắn dạng số. Hàng đóng gói dùng mã EAN-13 có sẵn."
          />
          <div className="space-y-4 p-5">
            <Select
              aria-label="Chọn món in tem"
              value={id ?? ""}
              onChange={(e) => pick(e.target.value)}
            >
              <option value="">Tem mẫu</option>
              {products.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </Select>
            {(!p || p.byWeight) && (
              <Field label="Khối lượng (g)">
                <Input
                  type="number"
                  min={1}
                  value={grams}
                  onChange={(e) => count(Number(e.target.value))}
                />
              </Field>
            )}
            {valid(code) ? (
              <>
                <div className="overflow-auto rounded-xl bg-sunk p-4">
                  <div
                    id="label-print"
                    className="mx-auto flex flex-col items-center justify-center overflow-hidden bg-white text-center text-black"
                    style={{
                      width: paper.width + "mm",
                      height: paper.height + "mm",
                      fontSize: "9pt",
                      lineHeight: 1.25,
                    }}
                  >
                    <strong className="max-w-full truncate">{p?.name ?? "Tem mẫu"}</strong>
                    <span>
                      {(!p || p.byWeight) && grams + " g · "}
                      {vnd(mulRatio(p?.price ?? 100000, p && !p.byWeight ? 1000 : grams, 1000))}
                    </span>
                    <svg
                      role="img"
                      aria-label={code}
                      viewBox="0 0 117 40"
                      width="100%"
                      height="49%"
                      preserveAspectRatio="none"
                      shapeRendering="crispEdges"
                    >
                      {[...bars(code)].map(
                        (b, i) =>
                          b === "1" && <rect key={i} x={i + 11} y={1} width="1" height="38" />,
                      )}
                    </svg>
                    <span className="tracking-widest">{code}</span>
                  </div>
                </div>
                <style>{`@media print{@page{size:${paper.width}mm ${paper.height}mm;margin:0}body *{visibility:hidden} #label-print,#label-print *{visibility:visible}#label-print{position:fixed;inset:0;margin:0}}`}</style>
                <Button
                  onClick={() => window.print()}
                  disabled={!p || (p.byWeight && !form?.active)}
                >
                  In tem
                </Button>
              </>
            ) : (
              <p>Kiểm tra lại mã hàng và khối lượng theo cấu trúc đã lưu.</p>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
