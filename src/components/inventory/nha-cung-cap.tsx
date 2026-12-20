"use client";
import { formatDayKey } from "@/lib/format";
import { useState } from "react";
import { PageHeader } from "@/components/admin/page-header";
import { Card, CardHeader, Empty, Notice } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { matchesSearch } from "@/lib/text";
import {
  Grid,
  Chip,
  Find,
  Choice,
  Text,
  Modal,
  field,
  money,
  vnd,
  useCommand,
  type Data,
} from "./common";
export function Suppliers({ d }: { d: Data }) {
  const { vendors } = d;
  const [id, select] = useState(""),
    [q, setQ] = useState(""),
    [debt, filter] = useState(false),
    [modal, open] = useState("");
  const { save, busy } = useCommand();
  const rows = vendors.filter(
    (v) => matchesSearch(v.name + " " + v.phone + " " + v.code, q) && (!debt || v.debt > 0),
  );
  const v = rows.find((v) => v.id === id) ?? rows[0],
    edit = modal === "edit" ? v : undefined;
  return (
    <div className="space-y-5">
      <PageHeader
        title="Nhà cung cấp"
        crumbs={["Kho", "Nhà cung cấp"]}
        description={
          vendors.length +
          " nhà cung cấp · Công nợ phải trả " +
          vnd(vendors.reduce((s, v) => s + Math.max(0, v.debt), 0))
        }
        actions={
          <Button variant="primary" onClick={() => open("new")}>
            + Nhà cung cấp
          </Button>
        }
      />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(360px,2fr)]">
        <Card className="admin-list-panel">
          <div className="admin-filters">
            <Find q={q} set={setQ} hint="Tên, điện thoại" />
            <Chip active={!debt} onClick={() => filter(false)}>
              Tất cả
            </Chip>
            <Chip active={debt} onClick={() => filter(true)}>
              Đang nợ
            </Chip>
          </div>
          {rows.length ? (
            <Grid
              numeric={[2, 4]}
              labels={["Nhà cung cấp", "Điện thoại", "Công nợ", "Nhập lần cuối", "Nhập tháng này"]}
            >
              {rows.map((s) => (
                <tr key={s.id} className={v?.id === s.id ? "bg-brand-50" : ""}>
                  <td>
                    <button onClick={() => select(s.id)} className="text-left font-bold">
                      {s.name}
                    </button>
                  </td>
                  <td>{s.phone || "—"}</td>
                  <td>{money(s.debt)}</td>
                  <td>{s.last ? formatDayKey(s.last) : "—"}</td>
                  <td>{money(s.total)}</td>
                </tr>
              ))}
            </Grid>
          ) : (
            <Empty title="Chưa có nhà cung cấp phù hợp" />
          )}
        </Card>
        {v && (
          <Card className="min-w-0">
            <CardHeader
              title={v.name}
              description={[v.code, v.phone, v.address].filter(Boolean).join(" · ")}
              actions={
                <Button size="sm" onClick={() => open("edit")}>
                  Sửa hồ sơ
                </Button>
              }
            />
            <div className="space-y-4 p-4">
              <Grid
                numeric={[2, 3, 4]}
                labels={["Ngày", "Chứng từ", "Tăng nợ", "Đã trả", "Trả hàng"]}
              >
                {d.orders
                  .filter((o) => o.supplierId === v.id)
                  .map((o) => (
                    <tr key={o.id}>
                      <td>{formatDayKey(o.day)}</td>
                      <td>
                        {o.code} {o.draft && "(tạm)"}
                      </td>
                      <td>{o.draft ? "—" : money(o.total)}</td>
                      <td>{o.draft ? "—" : money(o.paid)}</td>
                      <td>{money(o.returned)}</td>
                    </tr>
                  ))}
                {d.entries
                  .filter((e) => e.supplierId === v.id && e.source === "PAY")
                  .map((e) => (
                    <tr key={e.id}>
                      <td>{formatDayKey(e.day)}</td>
                      <td>Trả nợ</td>
                      <td>—</td>
                      <td>{money(-e.amount)}</td>
                      <td>—</td>
                    </tr>
                  ))}
              </Grid>
              <p className="text-sm text-subtle">
                Đầu kỳ {vnd(v.openingDebt)} · Tổng trả nợ riêng {vnd(v.sumPaid)}
              </p>
              <b className="block">
                {v.debt < 0 ? "Nhà cung cấp nợ lại " : "Còn phải trả "}
                {vnd(Math.abs(v.debt))}
              </b>
              {d.access.finance && (
                <Button
                  variant="primary"
                  disabled={v.debt <= 0 || !d.funds.length}
                  onClick={() => open("pay")}
                >
                  Trả nợ
                </Button>
              )}
              <Notice>
                {!d.funds.length
                  ? "Tạo quỹ tại Sổ quỹ để ghi nhận trả nợ."
                  : "Trả nợ tự tạo phiếu chi trong sổ quỹ."}
              </Notice>
            </div>
          </Card>
        )}
      </div>
      {(modal === "new" || edit) && (
        <Modal
          title={edit ? "Sửa nhà cung cấp" : "Thêm nhà cung cấp"}
          close={() => open("")}
          busy={busy}
          submit={(f) =>
            save({
              op: "supplier",
              id: edit?.id,
              code: field(f, "code"),
              name: field(f, "name"),
              phone: field(f, "phone"),
              address: field(f, "address"),
              openingDebt: Number(field(f, "debt")),
            })
          }
        >
          <div className="grid grid-cols-2 gap-3">
            <Text label="Mã nhà cung cấp" name="code" value={edit?.code} />
            <Text label="Tên nhà cung cấp" name="name" value={edit?.name} />
          </div>
          <Text label="Điện thoại" name="phone" optional value={edit?.phone} />
          <Text label="Địa chỉ" name="address" optional value={edit?.address} />
          <Text
            label="Công nợ đầu kỳ"
            name="debt"
            numeric="money"
            value={edit?.openingDebt ?? 0}
            locked={!!edit}
          />
        </Modal>
      )}
      {modal === "pay" && v && (
        <Modal
          title={"Trả nợ · " + v.name}
          close={() => open("")}
          busy={busy}
          label="Lập phiếu chi"
          submit={(f) =>
            save({
              op: "pay",
              supplierId: v.id,
              accountId: field(f, "account"),
              amount: Number(field(f, "amount")),
            })
          }
        >
          <Choice label="Quỹ chi" name="account" items={d.funds} />
          <Text label="Số tiền" numeric="money" name="amount" max={v.debt} value={v.debt} />
        </Modal>
      )}
    </div>
  );
}
