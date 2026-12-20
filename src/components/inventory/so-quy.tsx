"use client";
import { formatDayKey } from "@/lib/format";
import { useState } from "react";
import { PageHeader } from "@/components/admin/page-header";
import { Card, Empty, Notice } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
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
  field,
  labels,
  money,
  signed,
  useCommand,
  type Data,
} from "./common";
const actions: Record<string, string> = {
  account: "Thêm quỹ",
  defaultAccount: "Quỹ mặc định",
  transfer: "Chuyển quỹ",
  OUT: "Phiếu chi",
  IN: "Phiếu thu",
};
export function CashBook({ d }: { d: Data }) {
  const { funds } = d;
  const [q, setQ] = useState(""),
    [id, select] = useState(""),
    [kind, filter] = useState(""),
    [modal, open] = useState("");
  const { save, busy } = useCommand();
  const entries = d.entries.filter(
    (e) =>
      (!id || e.accountId === id) &&
      (!kind || e.source === kind) &&
      matchesSearch([e.category, e.note, e.id, e.sourceId].join(" "), q),
  );
  async function submit(f: FormData) {
    const accountId = field(f, "account"),
      amount = Number(field(f, "amount"));
    if (modal === "account")
      return save({
        op: "account",
        name: field(f, "name"),
        kind: field(f, "kind"),
        opening: amount,
        auto: f.has("auto"),
      });
    if (modal === "defaultAccount") return save({ op: modal, accountId });
    if (modal === "transfer")
      return save({ op: "transfer", fromId: accountId, toId: field(f, "to"), amount });
    return save({
      op: "cash",
      kind: f.has("salary") ? "SALARY" : modal,
      accountId,
      amount,
      category: field(f, "category"),
      includeInProfit: f.has("include"),
      note: field(f, "note") || undefined,
    });
  }
  return (
    <div className="space-y-5">
      <PageHeader
        title="Sổ quỹ"
        crumbs={["Tài chính", "Sổ quỹ"]}
        description={
          d.locked
            ? "Đã khóa đến hết " + d.locked
            : "Số dư tính từ phiếu đầu kỳ và các khoản thu, chi"
        }
        actions={
          <>
            <Lock d={d} />
            {Object.entries(actions).map(([key, name]) => (
              <Button
                key={key}
                disabled={
                  key === "transfer" ? funds.length < 2 : key !== "account" && !funds.length
                }
                onClick={() => open(key)}
                variant={
                  key === "IN" || (key === "account" && !funds.length) ? "primary" : "outline"
                }
              >
                {key === "transfer" || key === "defaultAccount" ? "" : "+ "}
                {name}
              </Button>
            ))}
          </>
        }
      />
      {funds.length ? (
        <Stats
          rows={funds.map((f) => [
            f.name,
            money(f.balance),
            labels[f.kind] + (f.auto ? " · Mặc định" : ""),
          ])}
        />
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
            {funds.map((f) => (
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
        {entries.length ? (
          <Grid
            numeric={[4]}
            labels={[
              "Phiếu",
              "Ngày",
              "Quỹ",
              "Loại thu chi",
              "Số tiền",
              "Tính vào lãi lỗ",
              "Ghi chú",
              "Người lập",
            ]}
          >
            {entries.map((e) => (
              <tr key={e.id}>
                <td title={e.sourceId} className="font-semibold">
                  {(e.amount < 0 ? "PC-" : "PT-") + e.id.slice(-8)}
                </td>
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
        <Modal
          title={actions[modal]}
          busy={busy}
          close={() => open("")}
          submit={submit}
          label={modal === "transfer" ? "Chuyển tiền" : "Lưu"}
        >
          {modal === "account" ? (
            <>
              <Text label="Tên quỹ" name="name" />
              <Choice
                label="Loại quỹ"
                name="kind"
                items={["CASH", "BANK", "WALLET"].map((id) => ({ id, name: labels[id] }))}
              />
              <label className="flex items-center gap-2 text-sm">
                <input name="auto" type="checkbox" defaultChecked />
                Đặt làm quỹ mặc định cho các giao dịch mới cùng loại
              </label>
              <Notice>
                Tiền mặt vào quỹ tiền mặt. Chuyển khoản, thẻ và tiền app đã đối soát vào ngân hàng
                mặc định.
              </Notice>
            </>
          ) : (
            <Choice name="account" label={modal === "transfer" ? "Từ quỹ" : "Quỹ"} items={funds} />
          )}
          {modal === "transfer" && (
            <Choice name="to" label="Đến quỹ" items={funds} value={funds[1]?.id} />
          )}
          {modal === "defaultAccount" ? (
            <Notice>
              Các giao dịch mới cùng loại sẽ ghi vào quỹ vừa chọn. Phiếu đã có vẫn thuộc quỹ gốc.
            </Notice>
          ) : (
            <Text
              numeric="money"
              label={modal === "account" ? "Số dư đầu kỳ" : "Số tiền"}
              name="amount"
            />
          )}
          {["IN", "OUT"].includes(modal) && (
            <>
              <Text label="Loại thu chi" name="category" placeholder="Tiền điện, mặt bằng…" />
              <Text label="Ghi chú" optional name="note" />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="include" />
                Tính vào kết quả kinh doanh
              </label>
              {modal === "OUT" && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="salary" />
                  Chi lương nhân viên, luôn tính vào chi phí
                </label>
              )}
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
