"use client";
import { formatDayKey } from "@/lib/format";
import { useState } from "react";
import { PageHeader } from "@/components/admin/page-header";
import { BranchIn, BranchName } from "@/components/admin/branch-scope";
import { Card, CardHeader, Empty, Notice } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useBranchScope } from "@/lib/client/branch-scope";
import { matchesSearch } from "@/lib/text";
import {
  Grid,
  Chip,
  Find,
  Choice,
  Text,
  Modal,
  PickPlace,
  field,
  money,
  vnd,
  pooled,
  useBranchColumn,
  useCommand,
  type Data,
} from "./common";
type Vendor = Data["vendors"][number];

function Profile({ edit, close }: { edit?: Vendor; close: () => void }) {
  const { save, busy } = useCommand();
  const { place } = useBranchScope();
  return (
    <Modal
      title={edit ? "Sửa nhà cung cấp" : "Thêm nhà cung cấp"}
      hint={place}
      close={close}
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
  );
}
function Pay({ v, funds, close }: { v: Vendor; funds: Data["funds"]; close: () => void }) {
  const { save, busy } = useCommand();
  const { place } = useBranchScope();
  return (
    <Modal
      title={"Trả nợ · " + v.name}
      hint={place}
      close={close}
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
      <Choice label="Quỹ chi" name="account" items={funds} />
      <Text label="Số tiền" numeric="money" name="amount" max={v.debt} value={v.debt} />
    </Modal>
  );
}
export function Suppliers({ d }: { d: Data }) {
  const { vendors } = d;
  const { wide, cols } = useBranchColumn();
  const [id, select] = useState(""),
    [q, setQ] = useState(""),
    [debt, filter] = useState(false),
    [modal, open] = useState<{ kind: "new" | "edit" | "pay"; branch: string } | null>(null);
  // Xem gộp thì nhà cung cấp trùng tên ở các chi nhánh là một dòng, công nợ và tiền nhập cộng lại
  const all = pooled(vendors, wide ? (v) => v.name.trim().toLowerCase() : (v) => v.id).map((v) => ({
    ...v,
    last:
      v.parts
        .map((p) => p.last ?? "")
        .sort()
        .at(-1) ?? "",
  }));
  const rows = all.filter(
    (v) => matchesSearch(v.name + " " + v.phone + " " + v.code, q) && (!debt || v.debt > 0),
  );
  const v = rows.find((v) => v.id === id) ?? rows[0];
  const same = new Set(v?.parts.map((p) => p.id));
  // Quỹ và quyền trả nợ là của chi nhánh có nhà cung cấp đang chọn
  const at = d.places.find((p) => p.branchId === v?.branchId),
    funds = d.funds.filter((f) => f.branchId === v?.branchId);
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
          <PickPlace d={d} variant="primary" onPick={(branch) => open({ kind: "new", branch })}>
            + Nhà cung cấp
          </PickPlace>
        }
      />
      <div
        className={
          "grid items-start gap-4 " + (v ? "xl:grid-cols-[minmax(0,3fr)_minmax(360px,2fr)]" : "")
        }
      >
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
              description={
                wide
                  ? v.parts.length + " chi nhánh cộng lại. Lọc một chi nhánh để sửa hồ sơ, trả nợ."
                  : [v.code, v.phone, v.address].filter(Boolean).join(" · ")
              }
              actions={
                wide ? undefined : (
                  <Button onClick={() => open({ kind: "edit", branch: v.branchId })}>
                    Sửa hồ sơ
                  </Button>
                )
              }
            />
            <div className="space-y-4 p-4">
              <Grid {...cols(["Ngày", "Chứng từ", "Tăng nợ", "Đã trả", "Trả hàng"], [2, 3, 4], 2)}>
                {d.orders
                  .filter((o) => same.has(o.supplierId))
                  .map((o) => (
                    <tr key={o.id}>
                      <td>{formatDayKey(o.day)}</td>
                      <td>
                        {o.code} {o.draft && "(tạm)"}
                      </td>
                      {wide && (
                        <td>
                          <BranchName id={o.branchId} />
                        </td>
                      )}
                      <td>{o.draft ? "—" : money(o.total)}</td>
                      <td>{o.draft ? "—" : money(o.paid)}</td>
                      <td>{money(o.returned)}</td>
                    </tr>
                  ))}
                {d.entries
                  .filter((e) => e.supplierId && same.has(e.supplierId) && e.source === "PAY")
                  .map((e) => (
                    <tr key={e.id}>
                      <td>{formatDayKey(e.day)}</td>
                      <td>Trả nợ</td>
                      {wide && (
                        <td>
                          <BranchName id={e.branchId} />
                        </td>
                      )}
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
              {!wide && at?.access.finance && (
                <Button
                  variant="primary"
                  disabled={v.debt <= 0 || !funds.length}
                  onClick={() => open({ kind: "pay", branch: v.branchId })}
                >
                  Trả nợ
                </Button>
              )}
              {!wide && (
                <Notice>
                  {!funds.length
                    ? "Tạo quỹ tại Sổ quỹ để ghi nhận trả nợ."
                    : "Trả nợ tự tạo phiếu chi trong sổ quỹ."}
                </Notice>
              )}
            </div>
          </Card>
        )}
      </div>
      {modal && (
        <BranchIn branch={modal.branch}>
          {modal.kind === "pay" ? (
            v && <Pay v={v} funds={funds} close={() => open(null)} />
          ) : (
            <Profile edit={modal.kind === "edit" ? v : undefined} close={() => open(null)} />
          )}
        </BranchIn>
      )}
    </div>
  );
}
