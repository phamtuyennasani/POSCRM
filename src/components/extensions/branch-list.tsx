"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Pencil } from "lucide-react";
import { Grid } from "@/components/admin/data-table";
import { Modal } from "@/components/inventory/common";
import { Button, buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useConfirm } from "@/components/ui/confirm";
import { Checkbox, Field, Input, Switch } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { newKey } from "@/lib/client/key";
import type { branchDirectory } from "@/modules/extensions/branches";

export type BranchRow = Awaited<ReturnType<typeof branchDirectory>>[number];

function useBranchCommand() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  // Gửi lại cùng một lệnh sau khi rớt mạng thì không tạo thêm chi nhánh thứ hai
  const last = useRef({ text: "", key: "" });
  async function run(body: object, done: string) {
    const text = JSON.stringify(body);
    if (text !== last.current.text) last.current = { text, key: newKey("branch") };
    setBusy(true);
    try {
      await apiFetch("/api/admin/chi-nhanh", { body, idempotencyKey: last.current.key });
      last.current = { text: "", key: "" };
      toast.success(done);
      router.refresh();
      return true;
    } finally {
      setBusy(false);
    }
  }
  return { busy, run };
}

/** Gợi ý mã tiếp theo để chủ quán không phải nghĩ: CN1, CN2 rồi CN3. */
function nextCode(rows: BranchRow[]) {
  const used = rows.map((r) => Number(/^CN(\d+)$/.exec(r.code)?.[1] ?? 0));
  return "CN" + (Math.max(rows.length, ...used) + 1);
}

export function BranchForm({
  branch,
  rows,
  close,
}: {
  branch?: BranchRow;
  rows: BranchRow[];
  close: () => void;
}) {
  const { busy, run } = useBranchCommand();
  const [main, setMain] = useState(!!branch?.main);
  const text = (f: FormData, k: string) => String(f.get(k) ?? "");
  return (
    <Modal
      title={branch ? "Sửa chi nhánh" : "Thêm chi nhánh"}
      hint={
        branch
          ? undefined
          : "Chi nhánh mới có thực đơn, bàn, máy in và nhân viên riêng, ban đầu để trống."
      }
      label={branch ? "Lưu" : "Thêm chi nhánh"}
      busy={busy}
      close={close}
      submit={(f) => {
        const data = {
          name: text(f, "name"),
          address: text(f, "address"),
          phone: text(f, "phone"),
          taxCode: text(f, "taxCode"),
          ...(main && !branch?.main && { main }),
        };
        return branch
          ? run({ op: "update", target: branch.id, ...data }, "Đã lưu " + data.name)
          : run({ op: "create", code: text(f, "code"), ...data }, "Đã thêm " + data.name);
      }}
    >
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_9rem]">
        <Field label="Tên chi nhánh" required>
          <Input name="name" data-autofocus required maxLength={150} defaultValue={branch?.name} />
        </Field>
        <Field label="Mã" required={!branch}>
          <Input
            name="code"
            required
            maxLength={10}
            pattern="[A-Za-z0-9_\-]+"
            className="uppercase"
            readOnly={!!branch}
            defaultValue={branch?.code ?? nextCode(rows)}
          />
        </Field>
      </div>
      <Field label="Địa chỉ" required hint="In trên hóa đơn của chi nhánh">
        <Input name="address" required maxLength={255} defaultValue={branch?.address} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Điện thoại">
          <Input name="phone" type="tel" maxLength={30} defaultValue={branch?.phone} />
        </Field>
        <Field label="Mã số thuế">
          <Input name="taxCode" maxLength={20} defaultValue={branch?.taxCode} />
        </Field>
      </div>
      <div>
        <Checkbox
          checked={main}
          onChange={setMain}
          disabled={!!branch?.main || branch?.active === false}
          label="Chi nhánh chính"
        />
        <p className="mt-1 text-[13px] leading-5 text-subtle">
          {branch?.main
            ? "Đang là chi nhánh chính. Muốn đổi thì tích ở chi nhánh khác."
            : "Các trang Quản lý mở ra là chi nhánh chính. Tích ở đây thì chi nhánh đang chính thôi làm chính."}
        </p>
      </div>
      <p className="text-[13px] leading-5 text-subtle">
        {branch
          ? "Mã nằm trong số hóa đơn đã in nên không đổi được."
          : "Mã đứng đầu số hóa đơn, ví dụ " + nextCode(rows) + ". Tạo xong không đổi được."}
      </p>
    </Modal>
  );
}

export function BranchList({ rows, edit }: { rows: BranchRow[]; edit: (b: BranchRow) => void }) {
  const { busy, run } = useBranchCommand();
  const confirm = useConfirm();

  async function toggle(b: BranchRow, active: boolean) {
    if (!active && b.main) {
      toast.error(
        `${b.name} đang là chi nhánh chính`,
        "Tích chi nhánh khác làm chi nhánh chính rồi mới tắt được nơi này.",
      );
      return;
    }
    if (
      !active &&
      !(await confirm({
        title: `Tắt ${b.name}?`,
        message:
          "Nhân viên ở đây bị đăng xuất và không đăng nhập được, khách không quét QR gọi món được. Hóa đơn, kho và khách hàng vẫn còn nguyên, bật lại là dùng tiếp.",
        action: "Tắt chi nhánh",
        danger: true,
      }))
    )
      return;
    try {
      await run(
        { op: "active", target: b.id, active },
        active ? `Đã bật ${b.name}` : `Đã tắt ${b.name}`,
      );
    } catch (e) {
      toast.error(active ? "Chưa bật được" : "Chưa tắt được", errorMessage(e));
    }
  }

  async function makeMain(b: BranchRow) {
    try {
      await run({ op: "main", target: b.id }, `Chi nhánh chính là ${b.name}`);
    } catch (e) {
      toast.error("Chưa đổi được chi nhánh chính", errorMessage(e));
    }
  }

  return (
    <Card className="admin-list-panel">
      <Grid
        labels={["Chi nhánh", "Địa chỉ", "Chi nhánh chính", "Bàn", "Nhân viên", "Hoạt động", ""]}
        numeric={[3, 4]}
      >
        {rows.map((b) => (
          <tr key={b.id}>
            <td>
              <span className="font-semibold">{b.name}</span>
              <span className="mt-1 block text-xs font-normal whitespace-nowrap text-subtle">
                {b.code}
              </span>
            </td>
            <td className="sm:w-full sm:min-w-24">
              {b.address || "Chưa có địa chỉ"}
              {b.phone ? <span className="block text-[13px] text-subtle">{b.phone}</span> : null}
            </td>
            <td>
              {/* Lúc nào cũng có đúng một nơi được tích: tích nơi khác thì nơi này tự bỏ, không bỏ tích suông được */}
              <Checkbox
                checked={b.main}
                disabled={busy || b.main || !b.active}
                onChange={(on) => on && void makeMain(b)}
                aria-label={
                  b.main ? `${b.name} đang là chi nhánh chính` : `Đặt ${b.name} làm chi nhánh chính`
                }
                label={b.main ? "Đang là chính" : ""}
                className={b.main ? "font-semibold whitespace-nowrap text-brand-800" : "-ml-1.5"}
              />
            </td>
            <td className="whitespace-nowrap">
              {b.tables ? (
                <>
                  {b.tables} bàn
                  <span className="block text-[13px] text-subtle">{b.areas} khu vực</span>
                </>
              ) : (
                "Chưa có bàn"
              )}
            </td>
            <td>{b.staff}</td>
            <td>
              <Switch
                label={(b.active ? "Tắt " : "Bật ") + b.name}
                checked={b.active}
                disabled={busy}
                onChange={(v) => toggle(b, v)}
              />
            </td>
            <td>
              <div className="flex gap-2 sm:justify-end">
                <Button size="sm" onClick={() => edit(b)}>
                  <Pencil size={14} aria-hidden />
                  Sửa
                </Button>
                {b.active ? (
                  <Link
                    href={"/quan-ly?cn=" + encodeURIComponent(b.code)}
                    aria-label={"Xem số liệu " + b.name}
                    className={buttonClass({ size: "sm", variant: "soft" })}
                  >
                    Xem số liệu
                    <ArrowRight size={14} aria-hidden />
                  </Link>
                ) : null}
              </div>
            </td>
          </tr>
        ))}
      </Grid>
    </Card>
  );
}
