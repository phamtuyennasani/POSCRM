"use client";
import { DateInput } from "@/components/admin/date-input";
import { useMemo, useState } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { BranchIn, BranchName } from "@/components/admin/branch-scope";
import { Card, CardHeader, Empty, Notice } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { useBranchLink, useBranchScope } from "@/lib/client/branch-scope";
import { toMilli } from "@/lib/quantity";
import { mulRatio } from "@/lib/money";
import {
  Grid,
  Pick,
  Tag,
  Modal,
  Text,
  milli,
  Import,
  PickPlace,
  money,
  qty,
  vnd,
  only,
  useBranchColumn,
  useCommand,
  type Data,
} from "./common";

type Bill = Data["orders"][number];
type Line = { ingredientId: string; unit: string; q: string; price: string };
function value(s: string) {
  try {
    return toMilli(s);
  } catch {
    return 0;
  }
}

function Editor({
  d,
  b,
  suggest,
  done,
}: {
  d: Data;
  b?: Bill;
  suggest: boolean;
  done: () => void;
}) {
  const { save, busy } = useCommand();
  const { place } = useBranchScope();
  const link = useBranchLink();
  const [supplierId, choose] = useState(b?.supplierId ?? d.vendors[0]?.id ?? "");
  const make = (i: Data["ingredients"][number], q = 1000) => ({
    ingredientId: i.id,
    unit: i.unit,
    q: String(q / 1000),
    price: String(i.cost),
  });
  const [lines, setLines] = useState<Line[]>(() =>
    b
      ? b.items.map((i) => ({
          ingredientId: i.ingredientId,
          unit: i.unit,
          q: String(i.quantity / 1000),
          price: String(i.price),
        }))
      : suggest
        ? d.ingredients
            .filter((i) => i.suggestion > 0 && i.kind !== "SEMI")
            .map((i) => make(i, i.suggestion))
        : [],
  );
  const [discount, setDiscount] = useState(b?.discount ?? 0),
    [paid, setPaid] = useState(b?.paid ?? 0);
  const [fees, setFees] = useState(b?.costs ?? []);
  const [accountId, setAccount] = useState(b?.accountId ?? d.funds[0]?.id ?? "");
  const [day, setDay] = useState(b?.day ?? d.today);
  const totalLine = (l: Line) =>
    Number.isSafeInteger(Number(l.price)) ? mulRatio(Number(l.price), value(l.q), 1000) : 0;
  const subtotal = lines.reduce((s, l) => s + totalLine(l), 0),
    total = subtotal - discount + fees.reduce((s, f) => s + f.amount, 0);
  function patch(k: number, p: Partial<Line>) {
    setLines(lines.map((l, i) => (i === k ? { ...l, ...p } : l)));
  }
  async function submit(draft: boolean) {
    if (
      await save({
        op: "purchase",
        draft,
        replaceId: b?.id,
        day,
        supplierId,
        discount,
        paid,
        accountId: paid ? accountId : undefined,
        costs: fees,
        items: lines.map((l) => ({
          ingredientId: l.ingredientId,
          unit: l.unit,
          quantity: value(l.q),
          price: Number(l.price),
        })),
      })
    )
      done();
  }
  return (
    <Card className="min-w-0">
      <CardHeader
        title={b ? b.code + " · Phiếu tạm" : "Phiếu nhập mới"}
        description={
          [place, suggest && "Kiểm tra giá thực tế và số lượng trước khi nhập."]
            .filter(Boolean)
            .join(" · ") || undefined
        }
      />
      <div className="space-y-4 p-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Pick
            label="Nhà cung cấp"
            value={supplierId}
            set={choose}
            items={d.vendors}
            empty="Chọn nhà cung cấp"
          />
          {d.access.admin && (
            <Field label="Ngày nhập">
              <DateInput required value={day} onChange={(v) => v && setDay(v)} max={d.today} />
            </Field>
          )}
        </div>
        {!d.vendors.length && (
          <Notice>
            <Link className="underline" href={link("/quan-ly/nha-cung-cap")}>
              Thêm nhà cung cấp
            </Link>{" "}
            để tạo phiếu nhập.
          </Notice>
        )}
        {!d.ingredients.length ? (
          <Empty title="Chưa có nguyên liệu">
            <Link className="underline" href={link("/quan-ly/nguyen-lieu")}>
              Thêm nguyên liệu trước khi nhập kho
            </Link>
          </Empty>
        ) : (
          <>
            <Grid
              numeric={[2, 3, 4]}
              labels={[
                "Nguyên liệu",
                "Đơn vị mua",
                "Số lượng",
                "Đơn giá",
                "Thành tiền",
                "Quy đổi",
                "",
              ]}
            >
              {lines.map((l, k) => {
                const i = d.ingredients.find((i) => i.id === l.ingredientId)!;
                const factor = Number(
                  i.conversions.find((c) => c.unit === l.unit)?.factorMilli ?? 1000,
                );
                return (
                  <tr key={k}>
                    <td>
                      <Select
                        aria-label="Nguyên liệu"
                        className="min-w-36"
                        value={i.id}
                        onChange={(e) =>
                          patch(k, make(d.ingredients.find((i) => i.id === e.target.value)!))
                        }
                      >
                        {d.ingredients.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.name}
                          </option>
                        ))}
                      </Select>
                    </td>
                    <td>
                      <Select
                        aria-label="Đơn vị mua"
                        className="min-w-24"
                        value={l.unit}
                        onChange={(e) => {
                          const c = i.conversions.find((c) => c.unit === e.target.value);
                          patch(k, {
                            unit: e.target.value,
                            price: String(mulRatio(i.cost, c?.factorMilli ?? 1000, 1000)),
                          });
                        }}
                      >
                        {[i.unit, ...i.conversions.map((c) => c.unit)].map((u) => (
                          <option key={u}>{u}</option>
                        ))}
                      </Select>
                    </td>
                    <td>
                      <Input
                        type="number"
                        step=".001"
                        min=".001"
                        className="min-w-20"
                        aria-label="Số lượng"
                        value={l.q}
                        onChange={(e) => patch(k, { q: e.target.value })}
                      />
                    </td>
                    <td>
                      <Input
                        aria-label="Đơn giá"
                        className="min-w-28"
                        type="number"
                        min={0}
                        value={l.price}
                        onChange={(e) => patch(k, { price: e.target.value })}
                      />
                    </td>
                    <td>{money(totalLine(l))}</td>
                    <td>
                      {qty(mulRatio(value(l.q), factor, 1000))} {i.unit}
                    </td>
                    <td>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setLines(lines.filter((_, n) => n !== k))}
                      >
                        Bỏ
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </Grid>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="soft"
                disabled={lines.length >= d.ingredients.length}
                onClick={() => {
                  const i = d.ingredients.find((i) => !lines.some((l) => l.ingredientId === i.id));
                  if (i) setLines([...lines, make(i)]);
                }}
              >
                + Thêm dòng
              </Button>
              <Button onClick={() => setFees([...fees, { label: "Vận chuyển", amount: 0 }])}>
                + Chi phí nhập
              </Button>
            </div>
            {fees.map((fee, k) => (
              <div key={k} className="flex items-end gap-2">
                <Field label="Chi phí phân bổ">
                  <Input
                    value={fee.label}
                    onChange={(e) =>
                      setFees(fees.map((f, n) => (n === k ? { ...f, label: e.target.value } : f)))
                    }
                  />
                </Field>
                <Field label="Số tiền">
                  <Input
                    type="number"
                    min={1}
                    value={fee.amount}
                    onChange={(e) =>
                      setFees(
                        fees.map((f, n) =>
                          n === k ? { ...f, amount: Number(e.target.value) } : f,
                        ),
                      )
                    }
                  />
                </Field>
                <Button onClick={() => setFees(fees.filter((_, n) => n !== k))}>Bỏ</Button>
              </div>
            ))}
            <div className="ml-auto grid max-w-md grid-cols-2 items-center gap-3 text-sm">
              <span>Tiền hàng</span>
              <span className="text-right">{vnd(subtotal)}</span>
              <label htmlFor="discount">Giảm giá</label>
              <Input
                id="discount"
                type="number"
                min={0}
                value={discount}
                onChange={(e) => setDiscount(Number(e.target.value))}
              />
              <b>Cần trả</b>
              <b className="text-right text-lg">{vnd(total)}</b>
              {d.access.finance && (
                <>
                  <label htmlFor="paid">Trả ngay</label>
                  <Input
                    id="paid"
                    type="number"
                    min={0}
                    value={paid}
                    onChange={(e) => setPaid(Number(e.target.value))}
                  />
                  {paid > 0 && (
                    <div className="col-span-2">
                      <Pick
                        label="Quỹ thanh toán"
                        value={accountId}
                        set={setAccount}
                        items={d.funds}
                        empty="Chọn quỹ"
                      />
                    </div>
                  )}
                </>
              )}
              <span>Còn nợ</span>
              <b className="text-right">{vnd(total - paid)}</b>
            </div>
            <div className="flex justify-end gap-2">
              {[true, false].map((draft) => (
                <Button
                  key={String(draft)}
                  loading={busy}
                  variant={draft ? "outline" : "primary"}
                  disabled={
                    !lines.length ||
                    !supplierId ||
                    lines.some((l) => !l.price || value(l.q) <= 0) ||
                    total < paid ||
                    !!(paid && !accountId)
                  }
                  onClick={() => void submit(draft)}
                >
                  {draft ? "Lưu tạm" : "Hoàn thành"}
                </Button>
              ))}
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
function Detail({ d, b }: { d: Data; b: Bill }) {
  const [itemId, setItem] = useState("");
  const { save, busy } = useCommand();
  const { place } = useBranchScope();
  const selected = b.items.find((l) => l.id === itemId),
    i = d.ingredients.find((i) => i.id === selected?.ingredientId);
  return (
    <Card className="min-w-0">
      <CardHeader
        title={b.code + " · " + d.vendors.find((v) => v.id === b.supplierId)?.name}
        description={[place, b.day, "Đã nhập kho"].filter(Boolean).join(" · ")}
      />
      <div className="space-y-4 p-5">
        <Grid
          numeric={[1, 2, 3, 4]}
          labels={["Nguyên liệu", "Số lượng", "Đơn giá", "Giá trị nhập", "Đã trả hàng", ""]}
        >
          {b.items.map((l) => {
            const i = d.ingredients.find((i) => i.id === l.ingredientId)!;
            return (
              <tr key={l.id}>
                <td>{i.name}</td>
                <td>
                  {qty(l.quantity)} {l.unit}
                </td>
                <td>{money(l.price)}</td>
                <td>{money(l.value)}</td>
                <td>
                  {qty(l.returned)} {i.unit}
                </td>
                <td>
                  <Button disabled={l.qty <= l.returned} size="sm" onClick={() => setItem(l.id)}>
                    Trả hàng
                  </Button>
                </td>
              </tr>
            );
          })}
        </Grid>
        <p className="text-right text-sm">
          Giảm {vnd(b.discount)} · Chi phí {vnd(b.costs.reduce((s, c) => s + c.amount, 0))} · Trả
          hàng {vnd(b.returned)}
        </p>
        <p className="text-right font-semibold">
          Tổng nhập {vnd(b.total)} · Đã trả {vnd(b.paid)}
        </p>
      </div>
      {selected && i && (
        <Modal
          title={"Trả hàng · " + i.name}
          hint={[place, "Tiền hàng được trừ vào công nợ nhà cung cấp."].filter(Boolean).join(" · ")}
          close={() => setItem("")}
          label="Trả hàng nhập"
          busy={busy}
          submit={(f) => save({ op: "return", itemId, qtyMilli: milli(f, "qty") })}
        >
          <Text
            label={"Số lượng trả (" + i.unit + ")"}
            numeric="qty"
            name="qty"
            max={(selected.qty - selected.returned) / 1000}
          />
        </Modal>
      )}
    </Card>
  );
}
export function Purchases({ d, suggest }: { d: Data; suggest: boolean }) {
  const { wide, cols } = useBranchColumn();
  // Phiếu nhập là của một kho. Đang xem gộp thì phiếu mới phải chọn chi nhánh trước, gợi ý nhập cũng vậy.
  const home = d.places.length === 1 ? d.places[0].branchId : "";
  const [at, setAt] = useState(home);
  const [selected, set] = useState(suggest && home ? "suggest" : (d.orders[0]?.id ?? "new"));
  const bill = d.orders.find((o) => o.id === selected);
  const branch = bill?.branchId ?? at;
  const local = useMemo(() => only(d, branch), [d, branch]);
  return (
    <div className="space-y-5">
      <PageHeader
        title="Nhập hàng"
        crumbs={["Kho", "Nhập hàng"]}
        description="Phiếu tạm chưa cộng kho. Hoàn thành phiếu để ghi tồn và công nợ."
        actions={
          <>
            <Import type="purchase" d={d} />
            <PickPlace
              d={d}
              variant="primary"
              ask="Lập phiếu nhập cho chi nhánh nào?"
              onPick={(place) => {
                setAt(place || home);
                set("new");
              }}
            >
              + Phiếu nhập
            </PickPlace>
          </>
        }
      />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(320px,2fr)_minmax(0,3fr)]">
        <Card className="min-w-0">
          <CardHeader title="Phiếu nhập gần đây" />
          <div className="max-h-[68vh] overflow-auto p-4">
            {d.orders.length ? (
              <Grid {...cols(["Phiếu", "Ngày", "Nhà cung cấp", "Tổng", "Trạng thái"], [3])}>
                {d.orders.map((b) => (
                  <tr key={b.id} className={selected === b.id ? "bg-brand-50" : ""}>
                    <td>
                      <button
                        className="font-semibold text-brand-800 underline"
                        onClick={() => set(b.id)}
                      >
                        {b.code}
                      </button>
                    </td>
                    {wide && (
                      <td>
                        <BranchName id={b.branchId} />
                      </td>
                    )}
                    <td>{b.day.slice(5)}</td>
                    <td>{d.vendors.find((v) => v.id === b.supplierId)?.name}</td>
                    <td>{money(b.total)}</td>
                    <td>
                      <Tag dark={!b.draft}>
                        {b.draft ? "Phiếu tạm" : b.returned ? "Trả hàng" : "Hoàn thành"}
                      </Tag>
                    </td>
                  </tr>
                ))}
              </Grid>
            ) : (
              <Empty title="Chưa có phiếu nhập" />
            )}
          </div>
        </Card>
        {!branch ? (
          <Card className="min-w-0">
            <Empty title="Chưa chọn chi nhánh">
              Bấm + Phiếu nhập rồi chọn chi nhánh để lập phiếu mới.
            </Empty>
          </Card>
        ) : (
          <BranchIn branch={branch}>
            {bill && !bill.draft ? (
              <Detail d={local} b={bill} key={bill.id} />
            ) : (
              <Editor
                key={selected + branch}
                d={local}
                b={bill}
                suggest={selected === "suggest"}
                done={() => set(selected === "blank" ? "new" : "blank")}
              />
            )}
          </BranchIn>
        )}
      </div>
    </div>
  );
}
