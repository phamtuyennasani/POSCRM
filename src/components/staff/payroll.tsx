"use client";
import { DateInput } from "@/components/admin/date-input";
import { payPeriod, paidWork } from "./pay-labels";
import { useState } from "react";
import { PageHeader } from "@/components/admin/page-header";
import { Card, Empty } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Select } from "@/components/ui/field";
import {
  Grid,
  Stats,
  Modal,
  Text,
  Choice,
  useCommand,
  field,
  money,
  vnd,
} from "@/components/inventory/common";
import type { salaries } from "@/modules/staff/service";
import type { Slip } from "@/modules/staff/payroll";
import { basisLabels, type Contract } from "@/modules/staff/pay";
type Data = Awaited<ReturnType<typeof salaries>>;
const state: Record<string, string> = {
  DRAFT: "Đang tạo",
  ESTIMATE: "Tạm tính",
  LOCKED: "Đã chốt",
};
const actions: Record<string, string> = {
  pay: "Trả lương",
  advance: "Ứng lương",
  lock: "Chốt bảng lương",
  period: "Tạo kỳ lương",
};
export function Payroll({ d, today }: { d: Data; today: string }) {
  const [modal, set] = useState(""),
    [employee, choose] = useState(""),
    [period, select] = useState(""),
    [item, pick] = useState("");
  const { busy, save } = useCommand(),
    run = (data: unknown) => save(data, "/api/admin/staff");
  const p = d.periods.find((x) => x.id === period) ?? d.periods[0];
  const rows = p?.items.map((i) => ({ ...i, s: i.summary as unknown as Slip })) ?? [];
  const row = rows.find((r) => r.id === item);
  const person = d.staff.find((e) => e.id === employee) ?? d.staff[0],
    terms = person?.commissions[0];
  const targets = (terms?.targets ?? []) as Contract["targets"];
  const sum = (fn: (r: (typeof rows)[number]) => number) =>
    vnd(rows.reduce((n, r) => n + fn(r), 0));
  const start = today.slice(0, 8) + "01";
  return (
    <div className="space-y-5">
      <PageHeader
        title="Bảng lương"
        crumbs={["Nhân viên", "Bảng lương"]}
        description={
          p
            ? state[p.status] + " · " + payPeriod(p)
            : "Thiết lập lương theo nhân viên và kỳ làm việc"
        }
        actions={
          <>
            {p && (
              <Select
                aria-label="Kỳ lương"
                className="w-auto max-w-full text-sm"
                value={p.id}
                onChange={(e) => select(e.target.value)}
              >
                {d.periods.map((x) => (
                  <option key={x.id} value={x.id}>
                    {payPeriod(x)}
                  </option>
                ))}
              </Select>
            )}
            {d.manage && (
              <>
                <Button onClick={() => set("period")}>+ Kỳ lương</Button>
                <Button disabled={!person || !d.accounts.length} onClick={() => set("advance")}>
                  Ứng lương
                </Button>
                {p && p.status !== "LOCKED" && (
                  <Button loading={busy} onClick={() => run({ op: "estimate", id: p.id })}>
                    Tạm tính
                  </Button>
                )}
                {p?.status === "ESTIMATE" && (
                  <Button variant="primary" onClick={() => set("lock")}>
                    Chốt bảng lương
                  </Button>
                )}
              </>
            )}
          </>
        }
      />
      <Stats
        rows={[
          ["Tổng chi phí lương", sum((r) => r.s.gross)],
          ["Đã ứng", sum((r) => r.advance)],
          ["Còn phải trả", sum((r) => (r.paidAt ? 0 : r.net))],
          ["Hoa hồng, thưởng", sum((r) => r.s.commission + r.s.bonus)],
        ]}
      />
      <Card className="p-4">
        <Grid
          numeric={[2, 3, 4, 5, 6, 7, 8, 9]}
          labels={[
            "Nhân viên",
            "Cách tính",
            "Công",
            "Lương chính",
            "Làm thêm",
            "Phụ cấp",
            "Thưởng, hoa hồng",
            "Trừ, phạt",
            "Đã ứng",
            "Thực nhận",
            "",
          ]}
        >
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <button
                  className="font-semibold text-brand-700"
                  onClick={() => {
                    pick(r.id);
                    set("slip");
                  }}
                >
                  {r.s.name}
                </button>
              </td>
              <td>{basisLabels[r.s.basis]}</td>
              <td>{paidWork(r.s)}</td>
              {[
                r.s.base,
                r.s.overtimePay,
                r.s.extra,
                r.s.bonus + r.s.commission,
                r.s.deduction + r.s.fine,
                r.advance,
                r.net,
              ].map((v, i) => (
                <td className="num" key={i}>
                  {money(v)}
                </td>
              ))}
              <td>
                {r.paidAt ? (
                  "Đã trả"
                ) : p.status === "LOCKED" && r.net > 0 && d.manage ? (
                  <Button
                    size="sm"
                    disabled={!d.accounts.length}
                    onClick={() => {
                      pick(r.id);
                      set("pay");
                    }}
                  >
                    Trả lương
                  </Button>
                ) : null}
              </td>
            </tr>
          ))}
        </Grid>
        {!rows.length && (
          <Empty title="Chưa có dòng lương">
            Chọn nhân viên, lưu mức lương rồi tạo kỳ và bấm Tạm tính.
          </Empty>
        )}
        <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          Kỳ đã chốt không thể sửa. Chọn tên để xem phiếu lương.{" "}
          {d.accounts.length
            ? "Ứng và trả lương đều tạo phiếu chi."
            : "Hãy tạo quỹ ở Tài chính trước khi ứng hoặc trả lương."}
        </p>
      </Card>
      {d.manage && person ? (
        <Card className="space-y-4 p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-bold">Thiết lập lương</h2>
            <Select
              aria-label="Chọn nhân viên"
              className="max-w-xs"
              value={person.id}
              onChange={(e) => choose(e.target.value)}
            >
              {d.staff.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} · {e.title}
                </option>
              ))}
            </Select>
          </div>
          <form
            key={person.id + terms?.id}
            className="grid gap-4 md:grid-cols-2 xl:grid-cols-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget),
                n = (key: string) => Number(field(f, key));
              const targets = f.getAll("target").flatMap((v, i) => {
                const [kind, id] = String(v).split(":");
                return id ? [{ kind, id, amount: Number(f.getAll("commission")[i]) }] : [];
              });
              await run({
                op: "contract",
                employeeId: person.id,
                effective: field(f, "effective"),
                basis: field(f, "basis"),
                rate: n("rate"),
                overtimeBp: Math.round(n("ot") * 10000),
                extra: n("extra"),
                deduction: n("deduction"),
                bonusBp: Math.round(n("bonus") * 100),
                targets,
              });
            }}
          >
            <Field label="Áp dụng từ ngày">
              <DateInput
                name="effective"
                defaultValue={terms?.effective ?? (person.joined > start ? person.joined : start)}
                required
              />
            </Field>
            <Choice
              name="basis"
              label="Cách tính lương"
              items={Object.entries(basisLabels).map(([id, name]) => ({ id, name }))}
              value={terms?.basis}
            />
            <Text label="Mức lương (đ)" name="rate" numeric="money" value={terms?.rate} />
            <Text
              name="ot"
              label="Hệ số làm thêm"
              numeric="qty"
              value={(terms?.overtimeBp ?? 15000) / 10000}
            />
            <Text name="extra" label="Phụ cấp mỗi kỳ" numeric="money" value={terms?.extra ?? 0} />
            <Text
              name="deduction"
              label="Giảm trừ mỗi kỳ"
              numeric="money"
              value={terms?.deduction ?? 0}
            />
            <Text
              name="bonus"
              label="Thưởng doanh thu (%)"
              numeric="qty"
              value={(terms?.bonusBp ?? 0) / 100}
            />
            {[...targets, null].map((t, i) => (
              <div key={i} className="grid gap-3 md:col-span-2 sm:grid-cols-2">
                <Field label="Hoa hồng theo món hoặc nhóm">
                  <Select name="target" defaultValue={t ? t.kind + ":" + t.id : ""}>
                    <option value="">Không áp dụng</option>
                    {d.products.map((x) => (
                      <option key={x.id} value={"PRODUCT:" + x.id}>
                        {x.name}
                      </option>
                    ))}
                    {d.categories.map((x) => (
                      <option key={x.id} value={"CATEGORY:" + x.id}>
                        Nhóm · {x.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Text
                  name="commission"
                  label="Đồng mỗi đơn vị"
                  value={t?.amount ?? 0}
                  numeric="money"
                />
              </div>
            ))}
            <div className="col-span-full flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center">
              <p className="text-sm text-subtle">
                Làm thêm theo ngày quy đổi 8 giờ, lương cố định quy đổi 26 ngày mỗi kỳ. Kiểm tra quy
                ước trước khi chốt.
              </p>
              <Button type="submit" loading={busy} variant="primary">
                Lưu thiết lập
              </Button>
            </div>
          </form>
        </Card>
      ) : !person ? (
        <a href="/quan-ly/lich-lam-viec" className="text-brand-700">
          Thêm hồ sơ nhân viên
        </a>
      ) : null}
      {!!rows.length && (
        <Card className="space-y-4 p-5">
          <h2 className="font-semibold">Báo cáo nhân viên</h2>
          <Grid
            numeric={[1, 2, 3, 4, 5, 6, 7, 8]}
            labels={[
              "Nhân viên",
              "Ngày công",
              "Phút làm",
              "Làm thêm",
              "Đi muộn",
              "Về sớm",
              "Doanh số",
              "Hoa hồng",
              "Chi phí lương",
            ]}
          >
            {rows.map(({ s, id }) => (
              <tr key={id}>
                <td>{s.name}</td>
                <td>{s.days}</td>
                <td>{s.regular}</td>
                <td>{s.overtime}′</td>
                <td>{s.late}′</td>
                <td>{s.early}′</td>
                <td>{money(s.sales)}</td>
                <td>{money(s.commission)}</td>
                <td>{money(s.gross)}</td>
              </tr>
            ))}
          </Grid>
        </Card>
      )}
      {row && modal === "slip" && (
        <Dialog open title={"Phiếu lương · " + row.s.name} onClose={() => set("")}>
          <p>
            {payPeriod(p)} · {state[p.status]}
            <br />
            {basisLabels[row.s.basis]} · {paidWork(row.s)} · Làm thêm {row.s.overtime} phút
          </p>
          <dl className="mt-4 space-y-2">
            {Object.entries({
              "Lương chính": row.s.base,
              "Làm thêm": row.s.overtimePay,
              Thưởng: row.s.bonus,
              "Hoa hồng": row.s.commission,
              "Phụ cấp": row.s.extra,
              "Giảm trừ, phạt": -row.s.deduction - row.s.fine,
              "Đã ứng": -row.advance,
              "Thực nhận": row.net,
            }).map(([k, v]) => (
              <div
                className="flex justify-between border-b border-line py-2 last:font-bold"
                key={k}
              >
                <dt>{k}</dt>
                <dd>{vnd(v)}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-sm text-subtle">{row.paidAt ? "Đã thanh toán" : "Chưa chi"}</p>
        </Dialog>
      )}
      {actions[modal] && (
        <Modal
          title={actions[modal]}
          close={() => set("")}
          busy={busy}
          label={actions[modal]}
          submit={async (f) => {
            const get = (k: string) => field(f, k);
            if (modal === "period") {
              const ok = await run({ op: modal, start: get("start"), end: get("end") });
              if (ok) select("");
              return ok;
            }
            if (modal === "lock") return run({ op: modal, id: p.id });
            return run(
              modal === "advance"
                ? {
                    op: modal,
                    employeeId: get("employeeId"),
                    amount: Number(get("amount")),
                    accountId: get("accountId"),
                  }
                : { op: modal, id: item, accountId: get("accountId") },
            );
          }}
        >
          {modal === "period" ? (
            <>
              {["start", "end"].map((k, i) => (
                <Field key={k} label={i ? "Đến ngày" : "Từ ngày"}>
                  <DateInput name={k} defaultValue={i ? today : start} required />
                </Field>
              ))}
            </>
          ) : modal === "lock" ? (
            <p>
              Chốt kỳ {payPeriod(p)} gồm {rows.length} nhân viên? Sau khi chốt, bảng công và tiền
              lương của kỳ này không thể sửa.
            </p>
          ) : (
            <>
              {modal === "advance" ? (
                <>
                  <Choice
                    label="Nhân viên"
                    name="employeeId"
                    items={d.staff.filter((e) => !e.leftOn)}
                    value={person?.id}
                  />
                  <Text label="Số tiền ứng" name="amount" numeric="money" />
                </>
              ) : (
                <p>
                  {row?.s.name} · {vnd(row?.net ?? 0)}
                </p>
              )}
              <Choice label="Quỹ chi" name="accountId" items={d.accounts} />
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
