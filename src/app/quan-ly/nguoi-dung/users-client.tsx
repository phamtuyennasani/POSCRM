"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock3, UserRound } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Find } from "@/components/crm/common";
import { Grid } from "@/components/admin/data-table";
import { BranchName, BranchPick } from "@/components/admin/branch-scope";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, Notice, Empty } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Select, Switch } from "@/components/ui/field";
import { TimeInput } from "@/components/ui/time-input";
import { Pills } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi, useBranchScope } from "@/lib/client/branch-scope";
import { cn } from "@/lib/cn";
import { initials, matchesSearch } from "@/lib/text";
import { formatShortDate, formatTime } from "@/lib/format";
import { PIN_LENGTH } from "@/modules/auth/pin";

export interface UserRow {
  id: string;
  /** Chi nhánh của dòng này: một người làm chủ nhiều chi nhánh thì mỗi nơi một dòng. */
  branchId: string;
  displayName: string;
  username: string;
  loginMethod: "PIN" | "PASSWORD";
  active: boolean;
  roleId: string;
  roleName: string;
  roleCode: string | null;
  loginFrom: string | null;
  loginTo: string | null;
  ownDataOnly: boolean;
  lastLoginAt: string | null;
  lockedUntil: string | null;
}

interface RoleOption {
  id: string;
  name: string;
  code: string | null;
  branchId: string;
}

interface Draft {
  id: string | null;
  displayName: string;
  username: string;
  roleId: string;
  loginMethod: "PIN" | "PASSWORD";
  secret: string;
  loginFrom: string;
  loginTo: string;
  ownDataOnly: boolean;
}

function toDraft(u: UserRow | null, roles: { id: string; code: string | null }[]): Draft {
  if (!u) {
    return {
      id: null,
      displayName: "",
      username: "",
      roleId: roles.find((r) => r.code === "CASHIER")?.id ?? roles[0]?.id ?? "",
      loginMethod: "PIN",
      secret: "",
      loginFrom: "",
      loginTo: "",
      ownDataOnly: false,
    };
  }
  return {
    id: u.id,
    displayName: u.displayName,
    username: u.username,
    roleId: u.roleId,
    loginMethod: u.loginMethod,
    secret: "",
    loginFrom: u.loginFrom ?? "",
    loginTo: u.loginTo ?? "",
    ownDataOnly: u.ownDataOnly,
  };
}

export function UsersClient({
  meId,
  users,
  roles,
}: {
  meId: string;
  users: UserRow[];
  /** Vai trò của mọi chi nhánh đang xem; ô chọn vai trò chỉ liệt kê vai trò của chi nhánh đang sửa. */
  roles: RoleOption[];
}) {
  const router = useRouter();
  const apiFetch = useBranchApi();
  const { all, options, selected: branch, nameOf } = useBranchScope();
  const showBranch = all && options.length > 1;
  const [filter, setFilter] = useState<"all" | "active" | "inactive">("all");
  const [q, setQ] = useState("");
  // Hộp thoại đang mở cho người của chi nhánh nào; id trống là thêm mới
  const [open, setOpen] = useState<{ branchId: string; id: string | null } | null>(null);
  const [draft, setDraft] = useState<Draft>(() => toDraft(null, []));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const list = useMemo(
    () =>
      users.filter(
        (u) =>
          (filter === "all" || (filter === "active" ? u.active : !u.active)) &&
          (!q || matchesSearch(`${u.displayName} ${u.username}`, q)),
      ),
    [users, filter, q],
  );
  const isOpen = (u: UserRow) => u.id === open?.id && u.branchId === open.branchId;
  const selected = users.find(isOpen) ?? null;
  const branchRoles = roles.filter((r) => r.branchId === open?.branchId);
  const isOwner = branchRoles.find((r) => r.id === draft.roleId)?.code === "OWNER";

  function pick(branchId: string, u: UserRow | null) {
    setOpen({ branchId, id: u?.id ?? null });
    setDraft(
      toDraft(
        u,
        roles.filter((r) => r.branchId === branchId),
      ),
    );
    setError(null);
  }

  function close() {
    setOpen(null);
    setError(null);
  }
  async function save() {
    if (!open) return;
    setBusy(true);
    setError(null);
    try {
      const body = {
        displayName: draft.displayName,
        username: draft.username,
        roleId: draft.roleId,
        loginMethod: draft.loginMethod,
        secret: draft.secret || null,
        loginFrom: draft.loginFrom || null,
        loginTo: draft.loginTo || null,
        ownDataOnly: draft.ownDataOnly,
      };
      if (draft.id) {
        await apiFetch(`/api/admin/users/${draft.id}`, {
          method: "PUT",
          body,
          branch: open.branchId,
        });
        toast.success(
          "Đã lưu người dùng",
          draft.secret ? "Mã đăng nhập mới có hiệu lực ngay." : undefined,
        );
      } else {
        await apiFetch("/api/admin/users", { body, branch: open.branchId });

        toast.success(`Đã thêm ${draft.displayName}`);
      }
      close();
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function action(url: string, body: unknown, ok: string) {
    setBusy(true);
    try {
      await apiFetch(url, { body, branch: open?.branchId });
      toast.success(ok);
      router.refresh();
    } catch (e) {
      toast.error("Không làm được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  // Đếm người, không đếm dòng: chủ quán của hai chi nhánh vẫn là một người
  const people = [...new Map(users.map((u) => [u.id, u])).values()];
  const activeCount = people.filter((u) => u.active).length;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Nhân viên", "Người dùng"]}
        title="Người dùng"
        description={
          (all ? "Tất cả chi nhánh" : nameOf(branch ?? "")) + " · " + people.length + " người dùng"
        }
        actions={
          <BranchPick variant="primary" onPick={(branchId) => pick(branchId, null)}>
            + Thêm người dùng
          </BranchPick>
        }
      />

      <Card className="admin-list-panel">
        <div className="admin-filters">
          <Find q={q} set={setQ} hint="Tìm tên, tên đăng nhập" />
          <Pills
            value={filter}
            onChange={setFilter}
            items={[
              { value: "all", label: "Tất cả" },
              { value: "active", label: "Đang dùng", count: activeCount },
              { value: "inactive", label: "Đã ngừng", count: people.length - activeCount },
            ]}
          />
        </div>
        <Grid
          labels={[
            "Người dùng",
            ...(showBranch ? ["Chi nhánh"] : []),
            "Vai trò",
            "Giờ được vào",
            "Lần cuối",
            "Trạng thái",
          ]}
        >
          {list.map((u) => (
            <tr
              key={u.branchId + u.id}
              onClick={() => pick(u.branchId, u)}
              className={cn(
                "cursor-pointer border-b border-line-soft last:border-0 hover:bg-soft",
                isOpen(u) && "bg-brand-50/60",
              )}
            >
              <td className="py-3">
                <button
                  className="row-name flex items-center gap-3"
                  type="button"
                  aria-label={"Sửa người dùng " + u.displayName}
                  onClick={(e) => {
                    e.stopPropagation();
                    pick(u.branchId, u);
                  }}
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">
                    {initials(u.displayName, 1)}
                  </span>
                  <span>
                    <span className="block font-semibold">{u.displayName}</span>
                    <span className="block text-xs font-normal text-subtle">
                      {u.username} · {u.loginMethod === "PIN" ? "PIN" : "mật khẩu"}
                    </span>
                  </span>
                </button>
              </td>
              {showBranch ? (
                <td>
                  <BranchName id={u.branchId} />
                </td>
              ) : null}
              <td>
                {u.roleName}
                {u.ownDataOnly && u.roleCode !== "OWNER" ? (
                  <span className="block text-xs text-subtle">Chỉ xem của mình</span>
                ) : null}
              </td>
              <td className="num">
                {u.loginFrom && u.loginTo && u.roleCode !== "OWNER"
                  ? `${u.loginFrom} – ${u.loginTo}`
                  : "Không giới hạn"}
              </td>
              <td className="num">
                {u.lastLoginAt
                  ? `${formatShortDate(u.lastLoginAt)} ${formatTime(u.lastLoginAt)}`
                  : "—"}
              </td>
              <td>
                {!u.active ? (
                  <Badge tone="gray">Đã ngừng</Badge>
                ) : u.lockedUntil ? (
                  <Badge tone="amber">Khóa tạm đến {formatTime(u.lockedUntil)}</Badge>
                ) : (
                  <Badge tone="green">Đang dùng</Badge>
                )}
              </td>
            </tr>
          ))}
        </Grid>{" "}
        {list.length === 0 ? <Empty title="Không có người dùng phù hợp" /> : null}
      </Card>
      {open && (
        <Dialog
          open
          onClose={close}
          dismissable={!busy}
          description={"Chi nhánh làm việc · " + nameOf(open.branchId)}
          title={draft.id ? `Sửa người dùng · ${selected?.displayName ?? ""}` : "Thêm người dùng"}
          size="lg"
          footer={
            <>
              <Button disabled={busy} onClick={close}>
                Hủy
              </Button>
              <Button variant="primary" loading={busy} onClick={save}>
                {draft.id ? "Lưu" : "Thêm"}
              </Button>
            </>
          }
        >
          <section className="admin-form-section">
            <h3>
              <UserRound size={18} aria-hidden />
              Tài khoản
            </h3>
            <div className="admin-form-grid">
              <Field label="Tên hiển thị">
                <Input
                  data-autofocus
                  value={draft.displayName}
                  onChange={(e) => setDraft({ ...draft, displayName: e.target.value })}
                  placeholder="Ví dụ: Mai"
                />
              </Field>
              <Field label="Tên đăng nhập">
                <Input
                  value={draft.username}
                  onChange={(e) => setDraft({ ...draft, username: e.target.value.toLowerCase() })}
                  placeholder="mai"
                  autoCapitalize="off"
                />
              </Field>
              <Field label="Vai trò">
                <Select
                  value={draft.roleId}
                  onChange={(e) => setDraft({ ...draft, roleId: e.target.value })}
                >
                  {branchRoles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Đăng nhập bằng">
                <Select
                  value={draft.loginMethod}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      loginMethod: e.target.value as "PIN" | "PASSWORD",
                      secret: "",
                    })
                  }
                >
                  <option value="PIN">Mã PIN</option>
                  <option value="PASSWORD">Mật khẩu</option>
                </Select>
              </Field>
              <Field
                className="sm:col-span-2"
                label={
                  draft.id
                    ? draft.loginMethod === "PIN"
                      ? "Đổi PIN"
                      : "Đổi mật khẩu"
                    : draft.loginMethod === "PIN"
                      ? "Mã PIN"
                      : "Mật khẩu"
                }
                hint={
                  draft.id
                    ? "Để trống nếu không đổi"
                    : draft.loginMethod === "PIN"
                      ? `Đúng ${PIN_LENGTH} chữ số`
                      : "Ít nhất 8 ký tự"
                }
              >
                <Input
                  type="password"
                  inputMode={draft.loginMethod === "PIN" ? "numeric" : undefined}
                  autoComplete="new-password"
                  value={draft.secret}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      secret:
                        draft.loginMethod === "PIN"
                          ? e.target.value.replace(/\D/g, "").slice(0, PIN_LENGTH)
                          : e.target.value,
                    })
                  }
                  placeholder={draft.loginMethod === "PIN" ? `${PIN_LENGTH} số` : "Mật khẩu"}
                />
              </Field>
            </div>
          </section>
          <section className="admin-form-section">
            <h3>
              <Clock3 size={18} aria-hidden />
              Giờ đăng nhập
            </h3>
            {!isOwner && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Từ giờ">
                  <TimeInput
                    value={draft.loginFrom}
                    disabled={isOwner}
                    onChange={(loginFrom) => setDraft({ ...draft, loginFrom })}
                  />
                </Field>
                <Field label="Đến giờ">
                  {" "}
                  <TimeInput
                    value={draft.loginTo}
                    disabled={isOwner}
                    onChange={(loginTo) => setDraft({ ...draft, loginTo })}
                  />
                </Field>
              </div>
            )}
            <p className="mt-2 text-sm text-muted">
              {isOwner
                ? "Chủ quán không bị giới hạn giờ đăng nhập."
                : "Để trống cả hai ô nếu không giới hạn. Ca có thể qua nửa đêm. Phiên tự kết thúc khi hết giờ."}
            </p>
            <div className="mt-4 flex items-center gap-3">
              <div className="flex-1 text-sm font-semibold">
                Chỉ xem giao dịch và báo cáo của chính mình
                <span className="block text-xs font-normal text-subtle">
                  {isOwner
                    ? "Chủ quán luôn xem tất cả"
                    : "Chỉ thấy hóa đơn, ca, báo cáo của các ca mình mở hoặc kết; không xem báo cáo cả ngày, Tổng quan"}
                </span>
              </div>
              <Switch
                checked={draft.ownDataOnly && !isOwner}
                disabled={isOwner}
                onChange={(v) => setDraft({ ...draft, ownDataOnly: v })}
                label="Chỉ xem của mình"
              />
            </div>
            {selected?.lockedUntil && draft.id ? (
              <Notice tone="gold" className="mt-4">
                {selected.displayName} nhập sai PIN nhiều lần nên bị khóa tạm tới{" "}
                {formatTime(selected.lockedUntil)}. Quản lý có thể mở khóa ngay.
              </Notice>
            ) : null}
            {error ? (
              <Notice tone="red" className="mt-4">
                {error}
              </Notice>
            ) : null}
          </section>
          {draft.id && selected && (selected.lockedUntil || selected.id !== meId) ? (
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
              {draft.id && selected?.lockedUntil ? (
                <Button
                  disabled={busy}
                  onClick={() => action(`/api/admin/users/${draft.id}/unlock`, {}, "Đã mở khóa")}
                >
                  Mở khóa
                </Button>
              ) : null}
              {draft.id && selected && selected.id !== meId ? (
                selected.active ? (
                  <Button
                    variant="danger"
                    disabled={busy}
                    onClick={() =>
                      action(
                        `/api/admin/users/${draft.id}/active`,
                        { active: false },
                        `Đã ngừng ${selected.displayName}`,
                      )
                    }
                  >
                    Ngừng sử dụng
                  </Button>
                ) : (
                  <Button
                    disabled={busy}
                    onClick={() =>
                      action(
                        `/api/admin/users/${draft.id}/active`,
                        { active: true },
                        `Đã mở lại ${selected.displayName}`,
                      )
                    }
                  >
                    Dùng lại
                  </Button>
                )
              ) : null}
            </div>
          ) : null}
        </Dialog>
      )}
    </div>
  );
}
