"use client";
import { useConfirm } from "@/components/ui/confirm";

import { Fragment, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, Notice } from "@/components/ui/card";
import { Checkbox, Field, Input } from "@/components/ui/field";
import { Dialog } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi, useBranchScope, useUnsaved } from "@/lib/client/branch-scope";
import {
  roleAllowsPermission,
  PERMISSIONS,
  SCOPE_LABEL,
  type Scope,
} from "@/modules/auth/permissions";
import { cn } from "@/lib/cn";

interface RoleRow {
  id: string;
  name: string;
  code: string | null;
  isSystem: boolean;
  userCount: number;
  grants: Record<string, Scope>;
}

const GROUPS = ["Bán hàng", "Bếp", "Quản lý", "Hệ thống"] as const;

export function RolesClient({ roles }: { roles: RoleRow[] }) {
  const ask = useConfirm();
  const router = useRouter();
  const apiFetch = useBranchApi();
  const { place } = useBranchScope();
  const [matrix, setMatrix] = useState<Record<string, Record<string, Scope | null>>>(() =>
    Object.fromEntries(
      roles.map((r) => [
        r.id,
        Object.fromEntries(PERMISSIONS.map((p) => [p.code, r.grants[p.code] ?? null])),
      ]),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<{ mode: "new" | "copy" | "rename"; role?: RoleRow } | null>(
    null,
  );
  const [name, setName] = useState("");

  const dirty = useMemo(
    () =>
      roles.some((r) =>
        PERMISSIONS.some((p) => (r.grants[p.code] ?? null) !== matrix[r.id]?.[p.code]),
      ),
    [roles, matrix],
  );
  useUnsaved(dirty);

  function cycle(role: RoleRow, code: string) {
    if (role.isSystem || !roleAllowsPermission(role.code, code)) return;
    const def = PERMISSIONS.find((p) => p.code === code)!;
    const options: (Scope | null)[] = [null, "ALL", ...def.scopes];
    const cur = matrix[role.id][code];
    const next = options[(options.indexOf(cur) + 1) % options.length];
    setMatrix((m) => ({ ...m, [role.id]: { ...m[role.id], [code]: next } }));
  }

  async function save() {
    setBusy(true);
    try {
      const r = await apiFetch<{ changed: number }>("/api/admin/roles/permissions", {
        method: "PUT",
        body: matrix,
      });
      toast.success(
        `Đã lưu ${r.changed} thay đổi quyền`,
        "Người đang đăng nhập nhận quyền mới ở thao tác kế tiếp.",
      );
      router.refresh();
    } catch (e) {
      toast.error("Không lưu được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function submitDialog() {
    if (!dialog) return;
    setBusy(true);
    try {
      if (dialog.mode === "rename") {
        await apiFetch(`/api/admin/roles/${dialog.role!.id}`, { method: "PATCH", body: { name } });
      } else {
        await apiFetch("/api/admin/roles", {
          body: { name, copyFromId: dialog.mode === "copy" ? dialog.role!.id : null },
        });
      }
      toast.success(
        dialog.mode === "copy"
          ? `Đã sao chép thành "${name}"`
          : dialog.mode === "new"
            ? `Đã tạo vai trò "${name}"`
            : "Đã đổi tên",
      );
      setDialog(null);
      router.refresh();
      setTimeout(() => window.location.reload(), 150);
    } catch (e) {
      toast.error("Không làm được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(role: RoleRow) {
    if (
      !(await ask({
        title: "Xóa vai trò?",
        message: `Xóa “${role.name}” khỏi danh sách vai trò.`,
        action: "Xóa vai trò",
        danger: true,
      }))
    )
      return;
    try {
      await apiFetch(`/api/admin/roles/${role.id}`, { method: "DELETE" });
      toast.success(`Đã xóa vai trò "${role.name}"`);
      window.location.reload();
    } catch (e) {
      toast.error("Không xóa được", errorMessage(e));
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Nhân viên", "Vai trò, quyền"]}
        title="Vai trò, quyền"
        description="Vai trò là bộ quyền mặc định, sửa được. Máy chủ kiểm tra quyền ở mọi thao tác, không chỉ ẩn nút."
        actions={
          <Button
            variant="primary"
            onClick={() => {
              setName("");
              setDialog({ mode: "new" });
            }}
          >
            + Vai trò mới
          </Button>
        }
      />
      <div className="grid gap-5 xl:grid-cols-[280px_minmax(0,1fr)]">
        <Card className="h-fit p-5">
          <h2 className="text-[17px] font-bold">Vai trò</h2>
          <div className="mt-3 flex flex-col gap-2.5">
            {roles.map((r) => (
              <div
                key={r.id}
                className="flex items-center gap-2 rounded-xl border border-line px-3 py-2.5"
              >
                <button
                  className="min-w-0 flex-1 text-left"
                  disabled={r.isSystem}
                  onClick={() => {
                    setName(r.name);
                    setDialog({ mode: "rename", role: r });
                  }}
                  title={r.isSystem ? undefined : "Đổi tên"}
                >
                  <div className="truncate text-sm font-semibold">{r.name}</div>
                  <div className="text-xs text-subtle">{r.userCount} người</div>
                </button>
                {r.code !== "WAITER" ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      setName(`${r.name} (bản sao)`);
                      setDialog({ mode: "copy", role: r });
                    }}
                  >
                    Sao chép
                  </Button>
                ) : null}
                {!r.isSystem && r.userCount === 0 ? (
                  <button
                    type="button"
                    aria-label={`Xóa ${r.name}`}
                    onClick={() => remove(r)}
                    className="flex size-8 shrink-0 items-center justify-center rounded-ctl text-faint hover:bg-sunk hover:text-danger-700"
                  >
                    <Trash2 size={16} />
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        </Card>

        <Card className="overflow-hidden p-5">
          <div className="flex items-center gap-3">
            <h2 className="flex-1 text-[17px] font-bold">Bảng quyền</h2>
            <Button variant="dark" disabled={!dirty} loading={busy} onClick={save}>
              Lưu thay đổi
            </Button>
          </div>
          <p className="mt-1 text-xs text-subtle">
            Bấm vào ô để đổi: không có → được làm → {`"cần PIN quản lý"`} hoặc {`"chỉ ca của mình"`}{" "}
            (nếu quyền đó có lựa chọn này).
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="admin-table admin-matrix w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-line-soft text-left text-[13px] text-subtle">
                  <th className="py-2.5 font-semibold">Quyền</th>
                  {roles.map((r) => (
                    <th key={r.id} className="px-2 font-semibold">
                      {r.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {GROUPS.map((g) => (
                  <Fragment key={g}>
                    <tr className="border-b border-line-soft">
                      <td
                        colSpan={roles.length + 1}
                        className="pt-4 pb-2 text-[13px] font-bold text-gold-900 uppercase"
                      >
                        {g}
                      </td>
                    </tr>
                    {PERMISSIONS.filter((p) => p.group === g).map((p) => (
                      <tr key={p.code} className="border-b border-line-soft last:border-0">
                        <td className="py-3 pr-3">{p.label}</td>
                        {roles.map((r) => {
                          const scope = matrix[r.id]?.[p.code] ?? null;
                          return (
                            <td key={r.id} className="px-2 py-2">
                              {scope === "APPROVAL" || scope === "OWN" ? (
                                <button
                                  onClick={() => cycle(r, p.code)}
                                  className={cn(
                                    "rounded-full px-2 py-1 text-[11px] font-semibold whitespace-nowrap",
                                    scope === "APPROVAL"
                                      ? "bg-warn-100 text-warn-900"
                                      : "bg-sunk-2 text-muted",
                                  )}
                                >
                                  {SCOPE_LABEL[scope]}
                                </button>
                              ) : (
                                <Checkbox
                                  aria-label={`${r.name} · ${p.label}`}
                                  checked={scope === "ALL"}
                                  disabled={r.isSystem || !roleAllowsPermission(r.code, p.code)}
                                  onChange={() => cycle(r, p.code)}
                                />
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <Notice tone="gold" className="mt-4">
            Đổi quyền được ghi vào nhật ký thao tác: ai đổi, lúc nào, quyền nào trước và sau. Vai
            trò Chủ quán (Admin) có quyền vào trang Quản lý. Thu ngân và Quản lý làm việc tại POS.
            Quản lý có thêm báo cáo ca đang mở và lịch làm việc. Quyền hoàn tiền và duyệt PIN theo
            từng dòng trong bảng.
          </Notice>
        </Card>
      </div>

      <Dialog
        open={!!dialog}
        onClose={() => setDialog(null)}
        size="sm"
        title={
          dialog?.mode === "copy"
            ? `Sao chép vai trò ${dialog.role?.name}`
            : dialog?.mode === "rename"
              ? "Đổi tên vai trò"
              : "Vai trò mới"
        }
        description={
          dialog?.mode === "copy"
            ? "Chỉ sao chép quyền bán hàng và bếp. Quyền quản trị và điều hành ca gắn với chức vụ."
            : place
        }
        footer={
          <>
            <Button onClick={() => setDialog(null)}>Hủy</Button>
            <Button variant="primary" loading={busy} onClick={submitDialog}>
              Lưu
            </Button>
          </>
        }
      >
        <Field label="Tên vai trò">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ví dụ: Thu ngân ca tối"
          />
        </Field>
      </Dialog>
    </div>
  );
}
