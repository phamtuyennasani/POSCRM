"use client";
import { useState } from "react";
import { PageHeader } from "@/components/admin/page-header";
import { Card, CardHeader, Empty } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { useUnsaved } from "@/lib/client/branch-scope";
import { matchesSearch } from "@/lib/text";
import { mulRatio } from "@/lib/money";
import { toMilli } from "@/lib/quantity";
import { Grid, Find, Import, useCommand, labels, money, qty, vnd, type Data } from "./common";

type Target = Data["targets"][number];
function Editor({ d, t }: { d: Data; t: Target }) {
  const saved = t.lines.map((l) => ({ id: l.ingredientId, value: String(l.qtyMilli / 1000) }));
  const [lines, set] = useState(saved);
  const { save, busy } = useCommand();
  // Định lượng đang sửa dở: đổi chi nhánh thì hỏi lại, vì định lượng là của một chi nhánh
  useUnsaved(JSON.stringify(lines) !== JSON.stringify(saved));
  const options = d.ingredients.filter((i) => t.target !== "SEMI" || i.kind === "RAW");
  const summary = lines.map((l) => {
    const i = options.find((i) => i.id === l.id);
    let n = 0;
    try {
      n = toMilli(l.value);
    } catch {}
    return { i, n, cost: i ? mulRatio(i.cost, n, 1000) : 0 };
  });
  const total = summary.reduce((s, l) => s + l.cost, 0);
  return (
    <Card>
      <CardHeader
        title={t.name}
        description={
          labels[t.target] +
          " · Định lượng cho một đơn vị. Cỡ chưa khai báo sẽ dùng định lượng của món."
        }
        actions={
          <Button
            disabled={!options.length}
            onClick={() => set([...lines, { id: options[0].id, value: "1" }])}
          >
            + Thành phần
          </Button>
        }
      />
      <div className="p-4">
        {lines.length ? (
          <Grid
            numeric={[2, 4]}
            labels={["Thành phần", "Loại", "Số lượng", "Đơn vị", "Giá vốn", ""]}
          >
            {lines.map((l, k) => (
              <tr key={k}>
                <td>
                  <Select
                    className="min-w-44"
                    aria-label="Thành phần"
                    value={l.id}
                    onChange={(e) =>
                      set(lines.map((r, j) => (k === j ? { ...r, id: e.target.value } : r)))
                    }
                  >
                    {options.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name}
                      </option>
                    ))}
                  </Select>
                </td>
                <td>{labels[summary[k].i?.kind ?? ""]}</td>
                <td>
                  <Input
                    className="min-w-24"
                    type="number"
                    step=".001"
                    min=".001"
                    aria-label="Số lượng"
                    value={l.value}
                    onChange={(e) =>
                      set(lines.map((r, j) => (k === j ? { ...r, value: e.target.value } : r)))
                    }
                  />
                </td>
                <td>{summary[k].i?.unit}</td>
                <td>{money(summary[k].cost)}</td>
                <td>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => set(lines.filter((_, j) => k !== j))}
                  >
                    Bỏ
                  </Button>
                </td>
              </tr>
            ))}
          </Grid>
        ) : (
          <Empty title={options.length ? "Chưa có thành phần" : "Chưa có nguyên liệu phù hợp"}>
            Thêm thành phần để tính giá vốn cho món này.
          </Empty>
        )}
        <div className="mt-4 flex flex-wrap items-center justify-end gap-4 text-sm">
          <span>
            Giá vốn <b>{vnd(total)}</b>
            {t.price > 0 ? " · " + ((total / t.price) * 100).toFixed(1) + "% giá bán" : ""}
          </span>
          <Button
            loading={busy}
            variant="primary"
            disabled={summary.some((l) => l.n <= 0) || (!t.lines.length && !lines.length)}
            onClick={() =>
              void save({
                op: "recipes",
                recipes: [
                  {
                    target: t.target,
                    targetId: t.id,
                    lines: lines.map((l, k) => ({ ingredientId: l.id, qtyMilli: summary[k].n })),
                  },
                ],
              })
            }
          >
            Lưu định lượng
          </Button>
        </div>
      </div>
    </Card>
  );
}
export function Recipes({ d }: { d: Data }) {
  const [id, select] = useState(d.targets[0]?.id),
    [q, setQ] = useState("");
  const t = d.targets.find((r) => r.id === id) ?? d.targets[0];
  return (
    <div className="space-y-5">
      <PageHeader
        title="Định lượng, giá vốn"
        crumbs={["Kho", "Định lượng, giá vốn"]}
        description="Món thường, combo, món theo cân và topping · Chọn cách tính giá vốn tại từng nguyên liệu"
        actions={<Import d={d} type="recipes" />}
      />
      <div className="grid items-start gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <Card className="space-y-3 p-4">
          <h2 className="font-bold">Món và thành phần</h2>
          <Find q={q} set={setQ} hint="Tên món, cỡ, topping" />
          <div className="max-h-[65vh] space-y-2 overflow-y-auto">
            {d.targets
              .filter((r) => matchesSearch(r.name + " " + (r.code ?? ""), q))
              .map((r) => (
                <button
                  key={r.id}
                  className={
                    "block w-full rounded-xl border p-3 text-left text-sm " +
                    (t?.id === r.id ? "border-brand-100 bg-brand-50" : "border-line hover:bg-soft")
                  }
                  onClick={() => select(r.id)}
                >
                  <b>{r.name}</b>
                  <span className="mt-1 block text-xs text-subtle">
                    {labels[r.target]} · {r.lines.length ? vnd(r.cost) : "Chưa định lượng"}
                  </span>
                </button>
              ))}
          </div>
        </Card>
        <div className="min-w-0 space-y-4">
          {t ? (
            <Editor key={t.id + JSON.stringify(t.lines)} d={d} t={t} />
          ) : (
            <Empty title="Chưa có món trong thực đơn" />
          )}
          <div className="grid items-start gap-4 [&>*:only-child]:col-span-full xl:grid-cols-2">
            {["SEMI", "MODIFIER"]
              .filter((kind) => d.targets.some((t) => t.target === kind))
              .map((kind) => (
                <Card key={kind}>
                  <CardHeader title={kind === "SEMI" ? "Bán thành phẩm" : "Định lượng topping"} />
                  <div className="p-4">
                    <Grid numeric={[2]} labels={["Tên", "Thành phần", "Giá vốn"]}>
                      {d.targets
                        .filter((t) => t.target === kind)
                        .map((t) => (
                          <tr key={t.id}>
                            <td>
                              <button
                                className="text-left font-semibold text-brand-800"
                                onClick={() => select(t.id)}
                              >
                                {t.name}
                              </button>
                            </td>
                            <td>
                              {t.lines
                                .map((l) => {
                                  const i = d.ingredients.find((i) => i.id === l.ingredientId)!;
                                  return i.name + " " + qty(l.qtyMilli) + " " + i.unit;
                                })
                                .join(", ") || "Chưa có"}
                            </td>
                            <td>{money(t.cost)}</td>
                          </tr>
                        ))}
                    </Grid>
                  </div>
                </Card>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}
