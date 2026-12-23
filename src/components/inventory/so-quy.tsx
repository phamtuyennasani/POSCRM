"use client";
import { formatDayKey } from "@/lib/format";
import { useState } from "react";
import { PageHeader } from "@/components/admin/page-header";
import { flowsOf } from "@/modules/inventory/flows";
import { BranchIn, BranchName } from "@/components/admin/branch-scope";
import { Card, Empty, Notice } from "@/components/ui/card";
import { Select } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import { useBranchScope } from "@/lib/client/branch-scope";
import { matchesSearch } from "@/lib/text";
import {
  Grid,
  Find,
  Stats,
  Period,
  Lock,
  Modal,
  Choice,
  Text,
  PickPlace,
  field,
  labels,
  money,
  signed,
  useBranchColumn,
  useCommand,
  lockNote,
  type Data,
  type Money,
} from "./common";
const actions: Record<string, string> = {
  account: "Thêm quỹ",
  defaultAccount: "Quỹ mặc định",
  transfer: "Chuyển quỹ",
  OUT: "Phiếu chi",
  IN: "Phiếu thu",
};
const asks: Record<string, string> = {
  defaultAccount: "Đổi quỹ mặc định của chi nhánh nào?",
  transfer: "Chuyển quỹ ở chi nhánh nào?",
};
type Fund = Data["funds"][number];
const KINDS = ["CASH", "BANK", "WALLET"] as const;
/** Chuyển quỹ cần hai quỹ, các phiếu khác cần một, còn thêm quỹ thì lúc nào cũng được. */
const ready = (key: string, funds: Fund[]) =>
  key === "account" || funds.length >= (key === "transfer" ? 2 : 1);

/** Hộp thoại lập phiếu, thêm quỹ của một chi nhánh: chỉ thấy quỹ của nơi đó và ghi vào đúng nơi đó. */
function Voucher({ kind, funds, close }: { kind: string; funds: Fund[]; close: () => void }) {
  const { save, busy } = useCommand();
  const { place } = useBranchScope();
  async function submit(f: FormData) {
    const accountId = field(f, "account"),
      amount = Number(field(f, "amount"));
    if (kind === "account")
      return save({
        op: "account",
        name: field(f, "name"),
        kind: field(f, "kind"),
        opening: amount,
        auto: f.has("auto"),
      });
    if (kind === "defaultAccount") return save({ op: kind, accountId });
    if (kind === "transfer")
      return save({ op: "transfer", fromId: accountId, toId: field(f, "to"), amount });
    return save({
      op: "cash",
      kind: f.has("salary") ? "SALARY" : kind,
      accountId,
      amount,
      category: field(f, "category"),
      includeInProfit: f.has("include"),
      note: field(f, "note") || undefined,
    });
  }
  return (
    <Modal
      title={actions[kind]}
      hint={place}
      busy={busy}
      close={close}
      submit={submit}
      label={kind === "transfer" ? "Chuyển tiền" : "Lưu"}
    >
      {kind === "account" ? (
        <>
          <Text label="Tên quỹ" name="name" />
          <Choice
            label="Loại quỹ"
            name="kind"
            items={KINDS.map((id) => ({ id, name: labels[id] }))}
          />
          <label className="flex items-center gap-2 text-sm">
            <input name="auto" type="checkbox" defaultChecked />
            Đặt làm quỹ mặc định cho các giao dịch mới cùng loại
          </label>
          <Notice>
            Tiền mặt vào quỹ tiền mặt. Chuyển khoản, thẻ và tiền app đã đối soát vào ngân hàng mặc
            định.
          </Notice>
        </>
      ) : (
        <Choice name="account" label={kind === "transfer" ? "Từ quỹ" : "Quỹ"} items={funds} />
      )}
      {kind === "transfer" && (
        <Choice name="to" label="Đến quỹ" items={funds} value={funds[1]?.id} />
      )}
      {kind === "defaultAccount" ? (
        <Notice>
          Các giao dịch mới cùng loại sẽ ghi vào quỹ vừa chọn. Phiếu đã có vẫn thuộc quỹ gốc.
        </Notice>
      ) : (
        <Text
          numeric="money"
          label={kind === "account" ? "Số dư đầu kỳ" : "Số tiền"}
          name="amount"
        />
      )}
      {["IN", "OUT"].includes(kind) && (
        <>
          <Text label="Loại thu chi" name="category" placeholder="Tiền điện, mặt bằng…" />
          <Text label="Ghi chú" optional name="note" />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="include" />
            Tính vào kết quả kinh doanh
          </label>
          {kind === "OUT" && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="salary" />
              Chi lương nhân viên, luôn tính vào chi phí
            </label>
          )}
        </>
      )}
    </Modal>
  );
}
export function CashBook({ d }: { d: Money }) {
  const { funds } = d;
  const { wide, cols } = useBranchColumn();
  const locked = lockNote(d, "Đã khóa");
  const [q, setQ] = useState(""),
    [id, select] = useState(""),
    [kind, filter] = useState(""),
    [modal, open] = useState<{ key: string; branch: string } | null>(null);
  // Chưa có phạm vi chi nhánh (branch rỗng) thì trang chỉ có một nơi, lấy hết
  const fundsAt = (branch: string) => funds.filter((f) => !branch || f.branchId === branch);
  const total = (rows: Fund[]) => money(rows.reduce((s, f) => s + f.balance, 0));
  // Xem gộp thì cộng số dư theo loại quỹ, không liệt kê quỹ của từng chi nhánh (quyết định 152)
  const kinds = KINDS.filter((k) => funds.some((f) => f.kind === k));
  const kindOf = new Map(funds.map((f) => [f.id, f.kind]));
  const tiles: [string, string, string][] = wide
    ? [
        ["Tổng số dư", total(funds), funds.length + " quỹ ở " + d.places.length + " chi nhánh"],
        ...kinds.map((k): [string, string, string] => {
          const rows = funds.filter((f) => f.kind === k);
          return [labels[k], total(rows), rows.length + " quỹ"];
        }),
      ]
    : funds.map((f) => [f.name, money(f.balance), labels[f.kind] + (f.auto ? " · Mặc định" : "")]);
  const entries = d.entries.filter(
    (e) =>
      (!id || (wide ? kindOf.get(e.accountId) === id : e.accountId === id)) &&
      (!kind || e.source === kind) &&
      matchesSearch([e.category, e.note, e.id, e.sourceId].join(" "), q),
  );
  // Xem gộp thì cộng theo loại thu chi trước, từng phiếu ở dưới
  const flows = wide ? flowsOf(entries) : [];
  return (
    <div className="space-y-5">
      <PageHeader
        title="Sổ quỹ"
        crumbs={["Tài chính", "Sổ quỹ"]}
        description={locked ?? "Số dư tính từ phiếu đầu kỳ và các khoản thu, chi"}
        actions={
          <>
            <Lock d={d} />
            {Object.entries(actions).map(([key, name]) => (
              <PickPlace
                d={d}
                key={key}
                ask={asks[key]}
                disabled={!d.places.some((p) => ready(key, fundsAt(p.branchId)))}
                onPick={(branch) =>
                  ready(key, fundsAt(branch))
                    ? open({ key, branch })
                    : toast.error("Chi nhánh này chưa đủ quỹ", "Thêm quỹ cho chi nhánh trước đã.")
                }
                variant={key === (funds.length ? "IN" : "account") ? "primary" : "outline"}
              >
                {key === "transfer" || key === "defaultAccount" ? "" : "+ "}
                {name}
              </PickPlace>
            ))}
          </>
        }
      />
      {funds.length ? (
        <Stats rows={tiles} />
      ) : (
        <Notice>
          Tạo quỹ tiền mặt, ngân hàng hoặc ví và khai báo số dư tại thời điểm bắt đầu ghi sổ.
        </Notice>
      )}
      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-end gap-3">
          <Period d={d} />
          <Find q={q} set={setQ} hint="Mã phiếu, nội dung" />
          <Select
            className="w-auto! max-w-full"
            aria-label="Lọc quỹ"
            value={id}
            onChange={(e) => select(e.target.value)}
          >
            <option value="">Tất cả quỹ</option>
            {(wide ? kinds.map((k) => ({ id: k, name: labels[k] })) : funds).map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Loại phiếu"
            className="w-auto!"
            value={kind}
            onChange={(e) => filter(e.target.value)}
          >
            <option value="">Tất cả loại</option>
            {Array.from(new Set(d.entries.map((e) => e.source))).map((k) => (
              <option key={k} value={k}>
                {labels[k]}
              </option>
            ))}
          </Select>
        </div>
        {wide && entries.length > 0 && (
          <Grid
            labels={["Loại thu chi", "Số phiếu", "Thu", "Chi", "Chênh lệch"]}
            numeric={[1, 2, 3, 4]}
          >
            {flows.map((f) => (
              <tr key={f.name}>
                <td className="font-semibold">{f.name}</td>
                <td>{f.count}</td>
                <td>{money(f.in)}</td>
                <td>{money(f.out)}</td>
                <td className={"font-semibold " + (f.in < f.out ? "text-danger-700" : "")}>
                  {money(f.in - f.out)}
                </td>
              </tr>
            ))}
            <tr className="font-bold">
              <td>Cộng</td>
              <td>{entries.length}</td>
              <td>{money(flows.reduce((n, f) => n + f.in, 0))}</td>
              <td>{money(flows.reduce((n, f) => n + f.out, 0))}</td>
              <td>{money(flows.reduce((n, f) => n + f.in - f.out, 0))}</td>
            </tr>
          </Grid>
        )}
        {wide && entries.length > 0 && <h2 className="pt-2 font-semibold">Từng phiếu</h2>}
        {entries.length ? (
          <Grid
            page={wide ? 20 : undefined}
            {...cols(
              [
                "Phiếu",
                "Ngày",
                "Quỹ",
                "Loại thu chi",
                "Số tiền",
                "Tính vào lãi lỗ",
                "Ghi chú",
                "Người lập",
              ],
              [4],
            )}
          >
            {entries.map((e) => (
              <tr key={e.id}>
                <td title={e.sourceId} className="font-semibold">
                  {(e.amount < 0 ? "PC-" : "PT-") + e.id.slice(-8)}
                </td>
                {wide && (
                  <td>
                    <BranchName id={e.branchId} />
                  </td>
                )}
                <td>{formatDayKey(e.day)}</td>
                <td>{funds.find((f) => f.id === e.accountId)?.name}</td>
                <td>{e.category}</td>
                <td
                  className={
                    "font-semibold " + (e.amount < 0 ? "text-danger-700" : "text-brand-700")
                  }
                >
                  {signed(e.amount)}
                </td>
                <td>
                  {e.include
                    ? "Có"
                    : e.source === "SALE" || e.source === "REFUND"
                      ? "Theo hóa đơn"
                      : "Không"}
                </td>
                <td>{e.note}</td>
                <td>{e.by}</td>
              </tr>
            ))}
          </Grid>
        ) : (
          <Empty title="Chưa có phiếu phù hợp" />
        )}
      </Card>
      {modal && (
        <BranchIn branch={modal.branch}>
          <Voucher kind={modal.key} funds={fundsAt(modal.branch)} close={() => open(null)} />
        </BranchIn>
      )}
    </div>
  );
}
