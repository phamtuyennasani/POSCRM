"use client";
import { useState } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { BranchIn } from "@/components/admin/branch-scope";
import { Card, CardHeader, Empty } from "@/components/ui/card";
import { Button, buttonClass } from "@/components/ui/button";
import { Switch } from "@/components/ui/field";
import { useBranchLink, useBranchScope } from "@/lib/client/branch-scope";
import { matchesSearch } from "@/lib/text";
import {
  field,
  milli,
  Choice,
  Text,
  Grid,
  Find,
  Chip,
  Modal,
  Import,
  PickPlace,
  Stats,
  Pending,
  pooled,
  sameMaterial,
  useBranchColumn,
  useCommand,
  qty,
  money,
  vnd,
  labels,
  type Data,
  type Material,
} from "./common";

function Edit({ i, close }: { i?: Material; close: () => void }) {
  const { save, busy } = useCommand();
  const { place } = useBranchScope();
  const [rows, setRows] = useState(i?.conversions.length ?? 0);
  return (
    <Modal
      size="lg"
      title={i ? "Sửa nguyên liệu" : "Thêm nguyên liệu"}
      hint={place}
      close={close}
      busy={busy}
      submit={(f) =>
        save({
          op: "ingredient",
          id: i?.id,
          code: field(f, "code"),
          name: field(f, "name"),
          groupName: field(f, "group"),
          kind: field(f, "kind"),
          unit: field(f, "unit"),
          unitCost: Number(field(f, "price")),
          costMode: field(f, "mode"),
          minMilli: milli(f, "min"),
          maxMilli: milli(f, "max"),
          conversions: Array.from({ length: rows }, (_, k) => ({
            unit: field(f, "unit" + k),
            factorMilli: milli(f, "factor" + k),
          })),
        })
      }
    >
      <div className="admin-form-grid">
        <Text label="Mã nguyên liệu" name="code" value={i?.code} />
        <Text label="Tên nguyên liệu" name="name" value={i?.name} />
        <Text label="Nhóm" name="group" value={i?.groupName} />
        <Choice
          name="kind"
          label="Loại"
          items={["RAW", "TOOL", "SEMI"].map((id) => ({ id, name: labels[id] }))}
          value={i?.kind}
          locked={!!i}
        />
        <Text
          label="Đơn vị cơ sở"
          name="unit"
          value={i?.unit}
          placeholder="kg, g, chai…"
          locked={!!i}
        />
        <Text label="Giá vốn ban đầu (đ)" numeric="money" name="price" value={i?.unitCost ?? 0} />
        <Text label="Tồn tối thiểu" numeric="qty" name="min" value={(i?.minMilli ?? 0) / 1000} />
        <Text label="Tồn tối đa" numeric="qty" name="max" value={(i?.maxMilli ?? 0) / 1000} />
      </div>
      <Choice
        label="Cách tính giá vốn"
        name="mode"
        value={i?.costMode}
        locked={!!i}
        items={[
          { id: "AVERAGE", name: "Bình quân gia quyền" },
          { id: "FIXED", name: "Cố định" },
        ]}
      />
      {Array.from({ length: rows }, (_, k) => (
        <div className="grid grid-cols-2 gap-3" key={k}>
          <Text label="Đơn vị mua" name={"unit" + k} value={i?.conversions[k]?.unit} />
          <Text
            name={"factor" + k}
            label="Số đơn vị cơ sở"
            numeric="qty"
            value={i?.conversions[k] ? i.conversions[k].factorMilli / 1000 : undefined}
          />
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setRows(rows + 1)}>+ Quy đổi đơn vị</Button>
        {rows > 0 && <Button onClick={() => setRows(rows - 1)}>Bỏ dòng cuối</Button>}
      </div>
    </Modal>
  );
}
/** Công tắc trừ kho và cảnh báo của một chi nhánh. */
function Policy({ p }: { p: Data["places"][number] }) {
  const { save, busy } = useCommand();
  return (
    <div className="space-y-4">
      {[
        ["Bật trừ kho và cảnh báo", p.enabled],
        ["Cho bán khi hết tồn", p.allowNegative],
      ].map(([label, val], k) => (
        <div key={k} className="flex items-center justify-between gap-3 text-sm font-semibold">
          {label}
          <Switch
            label={String(label)}
            disabled={!p.access.admin || busy}
            checked={!!val}
            onChange={(v) =>
              void save({
                op: "policy",
                enabled: k ? p.enabled : v,
                allowNegative: k ? v : p.allowNegative,
              })
            }
          />
        </div>
      ))}
      {!p.enabled && (
        <p className="text-xs text-muted">
          Bật sau khi nhập tồn đầu kỳ và định lượng. Chỉ áp dụng cho các đơn thu đủ tiền từ lúc bật.
        </p>
      )}
    </div>
  );
}
const badge = (tone: "red" | "gold" | "green") =>
  "rounded-full px-2 py-1 text-xs font-semibold whitespace-nowrap " +
  {
    red: "bg-danger-50 text-danger-700",
    gold: "bg-gold-100 text-gold-900",
    green: "bg-brand-100 text-brand-800",
  }[tone];
const low = (i: Material) => i.qty <= i.minMilli;
/** Tồn kho cộng của mọi chi nhánh, mỗi nguyên liệu một dòng. Sửa, nhập hàng là việc của từng kho nên không có ở đây. */
function Pool({ list }: { list: Material[] }) {
  return (
    <Grid
      numeric={[3, 4, 5]}
      labels={["Nguyên liệu", "Nhóm", "Đơn vị", "Số chi nhánh", "Tồn", "Giá trị tồn", "Tình trạng"]}
    >
      {pooled(list, sameMaterial).map((i) => {
        const out = i.parts.filter((x) => x.qty <= 0).length,
          short = i.parts.filter((x) => low(x) && x.qty > 0).length;
        return (
          <tr key={i.id}>
            <td className="font-semibold">{i.name}</td>
            <td>{i.groupName}</td>
            <td>{i.unit}</td>
            <td>{i.parts.length}</td>
            <td>{qty(i.qty)}</td>
            <td>{money(i.value)}</td>
            <td>
              <span className="flex flex-wrap gap-1.5">
                {out > 0 && <span className={badge("red")}>Hết ở {out} nơi</span>}
                {short > 0 && <span className={badge("gold")}>Sắp hết ở {short} nơi</span>}
                {!out && !short && <span className={badge("green")}>Đủ</span>}
              </span>
            </td>
          </tr>
        );
      })}
    </Grid>
  );
}
export function Materials({ d }: { d: Data }) {
  const [q, setQ] = useState(""),
    [filter, setFilter] = useState(0),
    [edit, setEdit] = useState<{ branch: string; i?: Material } | null>(null);
  const { wide } = useBranchColumn();
  const link = useBranchLink();
  const list = d.ingredients.filter(
    (i) =>
      matchesSearch(i.name + " " + i.code + " " + i.groupName, q) &&
      [true, low(i), i.kind === "SEMI", i.kind === "TOOL"][filter],
  );
  const needed = d.ingredients.filter((i) => i.suggestion > 0 && i.kind !== "SEMI");
  const suggestions = wide ? pooled(needed, sameMaterial) : needed;
  return (
    <div className="space-y-5">
      <PageHeader
        title="Nguyên liệu"
        crumbs={["Kho", "Nguyên liệu"]}
        description={
          wide
            ? "Tồn kho của " + d.places.length + " chi nhánh cộng lại. Lọc một chi nhánh để sửa."
            : d.ingredients.length + " nguyên liệu và công cụ dụng cụ · Tồn kho được tính từ sổ kho"
        }
        actions={
          <>
            <Import type="ingredient" d={d} />
            <PickPlace d={d} variant="primary" onPick={(branch) => setEdit({ branch })}>
              + Nguyên liệu
            </PickPlace>
          </>
        }
      />
      <Pending d={d} />
      <Stats
        rows={[
          [
            "Giá trị tồn kho",
            vnd(d.ingredients.reduce((s, i) => s + i.value, 0)),
            "Theo giá vốn trên sổ",
          ],
          ["Sắp hết", d.ingredients.filter((i) => low(i) && i.qty > 0).length],
          ["Hết", d.ingredients.filter((i) => i.qty <= 0).length],
          ["Hủy, hao hụt tháng này", vnd(d.ingredients.reduce((s, i) => s + i.waste, 0))],
        ]}
      />
      <div className="grid min-w-0 grid-cols-1 items-start gap-4">
        <Card className="admin-list-panel">
          <div className="admin-filters">
            <Find q={q} set={setQ} hint="Tên nguyên liệu, mã" />
            {["Tất cả", "Sắp hết", "Bán thành phẩm", "Công cụ dụng cụ"].map((s, k) => (
              <Chip key={s} active={filter === k} onClick={() => setFilter(k)}>
                {s}
              </Chip>
            ))}
          </div>
          {list.length && wide ? (
            <Pool list={list} />
          ) : list.length ? (
            <Grid
              numeric={[4, 5, 6]}
              labels={[
                "Nguyên liệu",
                "Nhóm",
                "Đơn vị",
                "Quy đổi",
                "Tồn",
                "Tối thiểu / tối đa",
                "Giá vốn",
                "Tình trạng",
              ]}
            >
              {list.map((i) => (
                <tr key={i.id}>
                  <td>
                    <button className="row-name" onClick={() => setEdit({ branch: i.branchId, i })}>
                      {i.name}
                    </button>
                  </td>
                  <td>{i.groupName}</td>
                  <td>{i.unit}</td>
                  <td>
                    {i.conversions
                      .map((c) => "1 " + c.unit + " = " + qty(c.factorMilli) + " " + i.unit)
                      .join(", ") || "—"}
                  </td>
                  <td>{qty(i.qty)}</td>
                  <td>
                    {qty(i.minMilli)} / {i.maxMilli ? qty(i.maxMilli) : "—"}
                  </td>
                  <td>{money(i.cost)}</td>
                  <td>
                    <span className={badge(i.qty <= 0 ? "red" : low(i) ? "gold" : "green")}>
                      {i.qty <= 0 ? "Hết" : low(i) ? "Sắp hết" : "Đủ"}
                    </span>
                  </td>
                </tr>
              ))}
            </Grid>
          ) : (
            <Empty
              title={d.ingredients.length ? "Không có nguyên liệu phù hợp" : "Chưa có nguyên liệu"}
            >
              Thêm nguyên liệu rồi{" "}
              <Link href={link("/quan-ly/kiem-kho")} className="underline">
                kiểm kho đầu kỳ
              </Link>
              .
            </Empty>
          )}
        </Card>
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(300px,1fr)]">
          <Card>
            <CardHeader
              title="Gợi ý nhập hàng hôm nay"
              description="Dựa trên định lượng đã bán 7 ngày gần nhất và mức tồn tối thiểu, tối đa."
            />
            <div className="p-4">
              {suggestions.length ? (
                <>
                  <Grid
                    numeric={[1, 2, 3]}
                    labels={["Nguyên liệu", "Dùng 7 ngày", "Tồn", "Gợi ý nhập"]}
                  >
                    {suggestions.map((i) => (
                      <tr key={i.id}>
                        <td>{i.name}</td>
                        <td>{qty(i.weekly)}</td>
                        <td>{qty(i.qty)}</td>
                        <td className="font-bold">
                          {qty(i.suggestion)} {i.unit}
                        </td>
                      </tr>
                    ))}
                  </Grid>
                  <div className="mt-4 flex flex-col gap-2">
                    {wide ? (
                      <p className="text-sm text-subtle">
                        Phiếu nhập là của từng kho: lọc một chi nhánh để tạo phiếu từ gợi ý.
                      </p>
                    ) : (
                      <Link
                        className={buttonClass({ variant: "primary" })}
                        href={link("/quan-ly/nhap-hang?suggest=1")}
                      >
                        Tạo phiếu nhập từ gợi ý
                      </Link>
                    )}
                  </div>
                </>
              ) : (
                <p className="text-sm text-subtle">Chưa có nguyên liệu cần nhập thêm.</p>
              )}
            </div>
          </Card>
          <Card className="space-y-4 p-5">
            <h2 className="font-bold">Cảnh báo khi gọi món</h2>
            {wide ? (
              <p className="text-sm text-ink-2">
                Trừ kho và cảnh báo đang bật ở {d.places.filter((p) => p.enabled).length}/
                {d.places.length} chi nhánh, cho bán khi hết tồn ở{" "}
                {d.places.filter((p) => p.allowNegative).length} chi nhánh. Lọc một chi nhánh để
                đổi.
              </p>
            ) : (
              d.places.map((p) => <Policy key={p.branchId} p={p} />)
            )}
          </Card>
        </div>
      </div>
      {edit && (
        <BranchIn branch={edit.branch}>
          <Edit i={edit.i} close={() => setEdit(null)} />
        </BranchIn>
      )}
    </div>
  );
}
