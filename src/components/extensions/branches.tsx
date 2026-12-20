"use client";
import { DateInput } from "@/components/admin/date-input";
import { Grid } from "@/components/admin/data-table";
import { useState, useRef } from "react";
import { BranchReport } from "./branch-report";
import { formatDayKey } from "@/lib/format";
import { BranchPicker } from "./switcher";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/field";
import { Modal, vnd } from "@/components/inventory/common";
import { useRouter } from "next/navigation";

import { newKey } from "@/lib/client/key";
import { apiFetch } from "@/lib/client/api";
import { toast } from "@/components/ui/toast";
import type { branchDesk } from "@/modules/extensions/branches";
type Data = Awaited<ReturnType<typeof branchDesk>>;
const actions = {
  create: "Tạo chi nhánh",
  assign: "Chuyển nhân viên",
  copy: "Phân phối thực đơn",
  share: "Liên kết khách",
  send: "Chuyển kho",
  receive: "Nhận hàng",
  hub: "Đồng bộ nội bộ",
};
type Action = keyof typeof actions;
export function Branches({
  branches,
  branchId,
  users,
  stock,
  roles,
  local,
  day,
  to,
  scope,
  report,
  totals,
  waiting,
  transfers,
}: Data) {
  const others = branches.filter((b) => b.id !== branchId);
  const [destination, set] = useState(""),
    [person, choose] = useState(""),
    [op, pick] = useState<Action>(),
    [busy, wait] = useState(false),
    [transfer, receive] = useState<Data["transfers"][number]>();
  const dest = others.find((o) => o.id === destination)?.id ?? others[0]?.id;
  const employee = users.find((p) => p.id === person);
  function changeStaff(id: string) {
    choose(id);
    pick("assign");
  }
  const name = (id: string) => branches.find((b) => b.id === id)?.name;
  const retry = useRef({ text: "", key: "" });
  const router = useRouter();
  async function send(f: FormData) {
    const body = {
      ...(op === "assign" && employee
        ? employee.userId
          ? { op, userId: employee.userId }
          : { op: "moveStaff", employeeId: employee.id }
        : { op }),
      dest,
      ...Object.fromEntries(f),
      enabled: !!f.get("enabled"),
      hold: !!f.get("hold"),
      transferId: transfer?.id,
      items:
        op === "receive"
          ? transfer?.items.map((i) => ({ id: i.id, qty: Math.round(1000 * Number(f.get(i.id))) }))
          : op === "send"
            ? stock.flatMap((i) =>
                Number(f.get(i.id)) > 0
                  ? [{ id: i.id, qty: Math.round(1000 * Number(f.get(i.id))) }]
                  : [],
              )
            : undefined,
    };
    const text = JSON.stringify(body);
    if (text !== retry.current.text) retry.current = { text, key: newKey("branch") };
    wait(true);
    try {
      const result = await apiFetch<{ products?: number; skipped?: number }>(
        "/api/admin/chi-nhanh",
        { body, idempotencyKey: retry.current.key },
      );
      retry.current.text = "";
      toast.success(
        op === "copy"
          ? result.products + " món · bỏ qua " + result.skipped + " quy tắc chưa tương thích"
          : op === "assign"
            ? "Đã chuyển " + employee?.name + " đến " + name(dest)
            : "Đã lưu",
      );
      router.refresh();
      return true;
    } finally {
      wait(false);
    }
  }
  return (
    <div className="space-y-5">
      <PageHeader
        title="Chi nhánh"

        crumbs={["Hệ thống"]}
        description={
          "Đang làm việc tại " + name(branchId) + ". Bộ lọc chỉ thay đổi số liệu đang xem."
        }
        actions={
          <>
            {others.length > 0 && <BranchPicker preferred={scope} />}
            <Button variant="primary" onClick={() => pick("create")}>
              <Plus size={17} />
              Tạo chi nhánh
            </Button>
          </>
        }
      />
      <BranchReport {...{ branches, scope, day, to, report, branchId }} onMove={changeStaff} />
      <Card>
        <CardHeader
          title={"Điều chuyển từ " + name(branchId)}
          description="Chọn chi nhánh nhận trước khi chuyển nhân viên, chuyển kho hoặc chia sẻ dữ liệu."
        />
        <div className="flex flex-wrap gap-2 p-5">
          {others.length ? (
            <>
              <Select
                className="max-w-xs"
                aria-label="Chi nhánh nhận"
                value={dest}
                onChange={(e) => set(e.target.value)}
              >
                {others.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
              {(["assign", "copy", "share", "send"] as const).map((k) => (
                <Button
                  key={k}
                  disabled={k === "assign" && !users.length}
                  onClick={() => (k === "assign" ? changeStaff("") : pick(k))}
                >
                  {actions[k]}
                </Button>
              ))}
            </>
          ) : (
            "Tạo thêm chi nhánh để bắt đầu."
          )}
        </div>
      </Card>
      <Card>
        <CardHeader title="Phiếu chuyển kho" />
        <div className="divide-y divide-line p-5">
          {!transfers.length && "Chưa có phiếu chuyển."}
          {transfers.map((t) => (
            <section className="py-3" key={t.id}>
              <div className="flex flex-wrap justify-between gap-3">
                <strong>
                  {name(t.branchId)} → {name(t.destination)} · CK-{t.id.slice(-8)}
                </strong>
                {t.receivedAt ? (
                  "Đã nhận"
                ) : t.destination === branchId ? (
                  <Button
                    onClick={() => {
                      receive(t);
                      pick("receive");
                    }}
                  >
                    Nhận hàng
                  </Button>
                ) : (
                  "Đang chuyển"
                )}
              </div>
              {t.items.map((i) => (
                <p key={i.id}>
                  {i.code} · gửi {i.sent / 1000} {i.unit}
                  {i.received != null &&
                    " · nhận " + i.received / 1000 + " · lệch " + (i.received - i.sent) / 1000}
                </p>
              ))}
            </section>
          ))}
        </div>
      </Card>

      <details className="rounded-card border border-line bg-white">
        <summary className="cursor-pointer px-5 py-4 text-sm font-semibold">
          Đồng bộ nội bộ · {name(branchId)} · {waiting} gói chờ
        </summary>
        <p className="px-5 text-sm text-subtle">
          Dữ liệu trung tâm đã nhận cho ngày {formatDayKey(day)}. Báo cáo phía trên lấy trực tiếp từ
          sổ tại quán.
        </p>
        <div className="overflow-x-auto p-5">
          <Grid
            labels={[
              "Chi nhánh",
              "Hóa đơn",
              "Sau hoàn",
              "Thu tiền",
              "Biến động kho",
              "Biến động quỹ",
            ]}
            numeric={[1, 2, 3, 4, 5]}
          >
            {[
              ...totals,
              {
                branchId: "",
                ...totals.reduce(
                  (v, r) => ({
                    orders: v.orders + r.orders,
                    net: v.net + r.net,
                    payments: v.payments + r.payments,
                    cash: v.cash + r.cash,
                    stock: v.stock + r.stock,
                  }),
                  { orders: 0, net: 0, payments: 0, cash: 0, stock: 0 },
                ),
              },
            ].map((r) => (
              <tr key={r.branchId} className="border-t border-line last:font-bold">
                <td className="p-2 text-left">{name(r.branchId) ?? "Cộng"}</td>
                <td>{r.orders}</td>
                {[r.net, r.payments, r.stock, r.cash].map((n, i) => (
                  <td key={i} className="p-2">
                    {vnd(n)}
                  </td>
                ))}
              </tr>
            ))}
          </Grid>
        </div>
        <div className="flex flex-wrap items-center gap-3 px-5 pb-5">
          <Button onClick={() => pick("hub")}>Đồng bộ nội bộ</Button>
          <span className="text-sm text-subtle">
            {!local.enabled
              ? "Chưa bật"
              : local.hold
                ? "Tạm ngưng nhận tại trung tâm"
                : "Đang đồng bộ"}
          </span>
        </div>
      </details>
      {op && (
        <Modal
          title={actions[op]}
          label={op === "assign" ? "Xác nhận chuyển" : "Lưu"}
          close={() => pick(undefined)}
          hint={
            op === "assign"
              ? "Từ " + name(branchId)
              : ["share", "send", "copy"].includes(op)
                ? "Nơi nhận · " + name(dest)
                : undefined
          }
          busy={busy}
          submit={send}
        >
          {op === "create" && (
            <>
              {[
                ["code", "Mã chi nhánh"],
                ["name", "Tên địa điểm kinh doanh"],
                ["address", "Địa chỉ xuất hóa đơn"],
                ["phone", "Điện thoại"],
                ["taxCode", "Mã số thuế"],
              ].map(([k, l]) => (
                <Field key={k} label={l}>
                  <Input name={k} required={["code", "name", "address"].includes(k)} />
                </Field>
              ))}
            </>
          )}
          {op === "assign" && (
            <>
              <Field label="Nhân viên">
                <Select required value={person} onChange={(e) => choose(e.target.value)}>
                  <option value="">Chọn nhân viên</option>
                  {users.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {p.title}
                      {p.username ? " · " + p.username : ""}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Chuyển đến">
                <Select required value={dest} onChange={(e) => set(e.target.value)}>
                  {others.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} · {b.code}
                    </option>
                  ))}
                </Select>
              </Field>
              {employee?.userId && (
                <Field label="Vai trò tại nơi nhận">
                  <Select key={dest + person} name="roleId" required defaultValue="">
                    <option value="">Chọn vai trò</option>
                    {roles
                      .filter((r) => r.branchId === dest)
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                  </Select>
                </Field>
              )}
              {employee?.multiAssigned && (
                <p className="rounded-ctl bg-warn-50 p-3 text-sm leading-5 text-warn-900">
                  Nhân viên này đang có nhiều phân công. Sau khi chuyển, hệ thống sẽ gỡ mọi phân
                  công ngoài chi nhánh nhận.
                </p>
              )}
              <p className="rounded-ctl bg-sunk p-3 text-sm leading-5 text-ink-2">
                {employee?.userId
                  ? "Sau khi chuyển, nhân viên sẽ đăng xuất khỏi các thiết bị và chỉ đăng nhập được ở nơi nhận. "
                  : ""}
                Lịch sử bán hàng, bảng công và lương vẫn ở chi nhánh cũ.
              </p>
            </>
          )}
          {op === "share" && (
            <>
              <p>
                Hai nơi cùng dùng tên, số điện thoại, số dư điểm và thẻ. Công nợ và lịch sử đơn vẫn
                tách riêng.
              </p>
              <Field label="Số điện thoại khách đã xác minh">
                <Input name="phone" pattern="0[0-9]{9}" required />
              </Field>
              <label>
                <input required type="checkbox" /> Đã đối chiếu hai hồ sơ và đồng ý liên kết số dư
              </label>
            </>
          )}
          {op === "copy" && (
            <>
              <p>
                Cập nhật các bản sao món, bảng giá, khuyến mại và thu khác. Bỏ qua mã ưu đãi, điều
                kiện nhóm khách và khu vực chưa khớp. Quán nhận cần gắn máy in cho khu bếp.
              </p>
              <label>
                <input required type="checkbox" /> Cập nhật các bản sao tại {name(dest)}
              </label>
            </>
          )}
          {op === "send" &&
            (!stock.length
              ? "Chưa có nguyên liệu trong kho."
              : stock.map((i) => (
                  <Field key={i.id} label={i.name + " · " + i.unit}>
                    <Input name={i.id} type="number" min={0} step=".001" placeholder="Số gửi" />
                  </Field>
                )))}
          {op === "receive" &&
            transfer?.items.map((i) => (
              <Field key={i.id} label={i.code + " · thực nhận (" + i.unit + ")"}>
                <Input
                  name={i.id}
                  type="number"
                  min={0}
                  step=".001"
                  defaultValue={i.sent / 1000}
                  required
                />
              </Field>
            ))}
          {op === "hub" && (
            <>
              <p>
                Đồng bộ trực tiếp trên máy quán. Chọn kỳ cần gửi bù. Sau đó hệ thống cập nhật hai
                ngày gần nhất mỗi phút.
              </p>
              <label>
                <input type="checkbox" name="enabled" defaultChecked={local.enabled} /> Bật đồng bộ
                chi nhánh này
              </label>
              <label>
                <input type="checkbox" name="hold" defaultChecked={local.hold} /> Tạm giữ gói trong
                hàng đợi
              </label>
              <Field label="Từ ngày">
                <DateInput name="from" required defaultValue={day} />
              </Field>
              <Field label="Đến ngày">
                <DateInput name="to" required defaultValue={to} />
              </Field>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
