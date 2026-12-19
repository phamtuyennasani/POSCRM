"use client";
import { useState } from "react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/field";
import { Modal, vnd } from "@/components/inventory/common";
import { useRouter } from "next/navigation";
import { useRef } from "react";
import { newKey } from "@/lib/client/key";
import { apiFetch } from "@/lib/client/api";
import { toast } from "@/components/ui/toast";
import type { branchDesk } from "@/modules/extensions/branches";
type Data = Awaited<ReturnType<typeof branchDesk>>;
const actions = {
  create: "Tạo chi nhánh",
  assign: "Phân quyền",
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
  totals,
  waiting,
  transfers,
}: Data) {
  const others = branches.filter((b) => b.id !== branchId);
  const [dest, set] = useState(others[0]?.id),
    [op, pick] = useState<Action>(),
    [busy, wait] = useState(false),
    [transfer, receive] = useState<Data["transfers"][number]>();
  const name = (id: string) => branches.find((b) => b.id === id)?.name;
  const retry = useRef({ text: "", key: "" });
  const router = useRouter();
  async function send(f: FormData) {
    const body = {
      op,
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
        description={
          "Đang làm việc tại " + name(branchId) + ". Chỉ xem số liệu nơi bạn có quyền chủ quán."
        }
        actions={
          <Button variant="primary" onClick={() => pick("create")}>
            Tạo chi nhánh
          </Button>
        }
      />
      <Card>
        <CardHeader
          title="Doanh thu sau hoàn"
          description={
            "Theo ngày bán · dữ liệu đã nhận ở trung tâm cục bộ. Còn " +
            waiting +
            " gói chờ tại chi nhánh này."
          }
          actions={
            <form className="flex gap-2">
              <Input name="day" type="date" defaultValue={day} required />
              <Button type="submit">Xem</Button>
            </form>
          }
        />
        <div className="overflow-x-auto p-5">
          <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
            <thead>
              <tr>
                {[
                  "Chi nhánh",
                  "Hóa đơn",
                  "Sau hoàn",
                  "Thu tiền",
                  "Biến động kho",
                  "Biến động quỹ",
                ].map((h) => (
                  <th key={h} className="p-2 first:text-left">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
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
            </tbody>
          </table>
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
      </Card>
      <Card>
        <CardHeader
          title="Thiết lập giữa các chi nhánh"
          description="Chọn nơi nhận để chuyển hàng, phân quyền hoặc chia sẻ dữ liệu."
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
                <Button key={k} onClick={() => pick(k)}>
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
      {op && (
        <Modal
          title={actions[op]}
          close={() => pick(undefined)}
          hint={
            ["share", "send", "copy", "assign"].includes(op)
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
              <Field label="Người dùng">
                <Select name="userId" required>
                  {users.map((u) => (
                    <option key={u.userId} value={u.userId}>
                      {u.user.displayName}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Vai trò tại nơi nhận">
                <Select name="roleId" required>
                  {roles
                    .filter((r) => r.branchId === dest)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                </Select>
              </Field>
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
              <label className="block">
                <input type="checkbox" name="enabled" defaultChecked={local.enabled} /> Bật đồng bộ
                chi nhánh này
              </label>
              <label className="block">
                <input type="checkbox" name="hold" defaultChecked={local.hold} /> Tạm giữ gói trong
                hàng đợi
              </label>
              <Field label="Từ ngày">
                <Input type="date" name="from" required defaultValue={day} />
              </Field>
              <Field label="Đến ngày">
                <Input type="date" name="to" required defaultValue={day} />
              </Field>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
