"use client";
import { formatDayKey } from "@/lib/format";
import { useState } from "react";
import { PageHeader } from "@/components/admin/page-header";
import { Card, CardHeader, Empty } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import {
  Grid,
  Tabs,
  Pending,
  Period,
  Lock,
  Choice,
  Text,
  Modal,
  dateField,
  field,
  milli,
  labels,
  money,
  qty,
  signed,
  useCommand,
  type Data,
} from "./common";
export function StockCard({ d }: { d: Data }) {
  const [id, select] = useState(""),
    [tab, set] = useState(0),
    [open, toggle] = useState(false);
  const { save, busy } = useCommand();
  const i = d.ingredients.find((r) => r.id === id) ?? d.ingredients[0];
  const production = tab === 2;
  const materials = production ? d.ingredients.filter((i) => i.kind === "SEMI") : d.ingredients;
  const lines = d.moves
    .filter(
      (m) =>
        [
          m.ingredientId === i?.id,
          ["INTERNAL", "WASTE", "CHECK", "CANCEL"].includes(m.kind),
          ["CONSUME", "PRODUCE"].includes(m.kind),
        ][tab],
    )
    .reduce<{
      remaining: number;
      rows: (Data["moves"][number] & { remaining: number; i: Data["ingredients"][number] })[];
    }>(
      (acc, m) => {
        const remaining = acc.remaining + m.qty;
        acc.rows.push({ ...m, remaining, i: d.ingredients.find((i) => i.id === m.ingredientId)! });
        return { remaining, rows: acc.rows };
      },
      { remaining: i?.openingQty ?? 0, rows: [] },
    )
    .rows.reverse();
  return (
    <div className="space-y-5">
      <PageHeader
        title="Thẻ kho, chứng từ"
        crumbs={["Kho", "Thẻ kho, chứng từ"]}
        description={
          d.locked ? "Đã khóa sổ đến hết " + d.locked : "Mỗi biến động đều gắn với chứng từ gốc"
        }
        actions={<Lock d={d} />}
      />
      <Pending d={d} />
      <Tabs
        items={["Thẻ kho", "Xuất hủy, nội bộ", "Sản xuất", "Xuất nhập tồn"]}
        tab={tab}
        set={set}
      />
      <Card className="min-w-0">
        <CardHeader
          title={
            [
              i ? "Thẻ kho · " + i.name : "Thẻ kho",
              "Xuất hủy và dùng nội bộ",
              "Sản xuất bán thành phẩm",
              "Tổng hợp xuất nhập tồn",
            ][tab]
          }
          actions={
            tab === 0 ? (
              <Select
                aria-label="Nguyên liệu"
                className="w-full max-w-full sm:w-auto"
                disabled={!i}
                value={i?.id ?? ""}
                onChange={(e) => select(e.target.value)}
              >
                {!i && <option value="">Chưa có nguyên liệu</option>}
                {d.ingredients.map((r) => (
                  <option value={r.id} key={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            ) : tab < 3 ? (
              <Button variant="primary" disabled={!materials.length} onClick={() => toggle(true)}>
                {production ? "+ Phiếu sản xuất" : "+ Phiếu xuất"}
              </Button>
            ) : null
          }
        />
        <div className="space-y-4 p-5">
          <Period d={d} />
          {tab === 3 ? (
            <Grid
              numeric={[2, 3, 4, 5, 6, 7]}
              labels={[
                "Nguyên liệu",
                "Đơn vị",
                "Đầu kỳ",
                "Nhập",
                "Xuất",
                "Cuối kỳ",
                "Hủy, hao hụt",
                "Giá trị cuối",
              ]}
            >
              {d.ingredients.map((r) => (
                <tr key={r.id}>
                  <td>
                    <button
                      onClick={() => {
                        select(r.id);
                        set(0);
                      }}
                      className="font-semibold text-brand-800"
                    >
                      {r.name}
                    </button>
                  </td>
                  <td>{r.unit}</td>
                  <td>{qty(r.openingQty)}</td>
                  <td>{qty(r.incoming)}</td>
                  <td>{qty(r.outgoing)}</td>
                  <td>{qty(r.qty)}</td>
                  <td>{money(r.waste)}</td>
                  <td>{money(r.value)}</td>
                </tr>
              ))}
            </Grid>
          ) : (
            <>
              {tab === 0 && i && (
                <p className="text-sm text-muted">
                  Đầu kỳ {qty(i.openingQty)} {i.unit} · Cuối kỳ {qty(i.qty)} {i.unit}
                </p>
              )}
              {lines.length ? (
                <Grid
                  numeric={tab === 0 ? [4, 5, 6, 7] : [4, 5, 6]}
                  labels={[
                    "Ngày",
                    "Chứng từ",
                    "Loại",
                    "Nguyên liệu",
                    "Nhập",
                    "Xuất",
                    ...(tab === 0 ? ["Tồn"] : []),
                    "Giá trị",
                    "Ghi chú",
                  ]}
                >
                  {lines.map((l) => (
                    <tr key={l.id}>
                      <td>{formatDayKey(l.day)}</td>
                      <td className="font-semibold" title={l.sourceId}>
                        {l.code}
                      </td>
                      <td>{labels[l.kind]}</td>
                      <td>{l.i.name}</td>
                      <td>{l.qty > 0 ? qty(l.qty) + " " + l.i.unit : "—"}</td>
                      <td>{l.qty < 0 ? qty(-l.qty) + " " + l.i.unit : "—"}</td>
                      {!tab && (
                        <td>
                          {qty(l.remaining)} {l.i.unit}
                        </td>
                      )}
                      <td>{signed(l.value)}</td>
                      <td>{l.note}</td>
                    </tr>
                  ))}
                </Grid>
              ) : (
                <Empty title="Chưa có phát sinh trong kỳ">
                  {production && !materials.length
                    ? "Thêm nguyên liệu loại bán thành phẩm và công thức trước khi sản xuất."
                    : ""}
                </Empty>
              )}
            </>
          )}
        </div>
      </Card>
      {open && (
        <Modal
          title={production ? "Sản xuất bán thành phẩm" : "Xuất kho"}
          close={() => toggle(false)}
          busy={busy}
          label="Ghi sổ"
          submit={(f) =>
            save({
              op: production ? "produce" : "issue",
              ingredientId: field(f, "ingredient"),
              qtyMilli: milli(f, "qty"),
              day: field(f, "day") || undefined,
              kind: field(f, "kind"),
              reason: field(f, "reason"),
            })
          }
        >
          <Choice
            name="ingredient"
            label={production ? "Bán thành phẩm" : "Nguyên liệu"}
            items={materials.map((i) => ({ id: i.id, name: i.name + " (" + i.unit + ")" }))}
          />
          <Text label="Số lượng theo đơn vị cơ sở" numeric="qty" name="qty" />
          {!production && (
            <>
              <Choice
                name="kind"
                label="Loại xuất"
                items={["WASTE", "INTERNAL"].map((id) => ({ id, name: labels[id] }))}
              />
              <Text label="Lý do hoặc mục đích" name="reason" />
              {dateField(d)}
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
