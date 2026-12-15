"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, Notice, Empty } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Select, Switch } from "@/components/ui/field";
import { Pills } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import { initials, matchesSearch } from "@/lib/text";
import { formatShortDate, formatTime } from "@/lib/format";
import { PIN_LENGTH } from "@/modules/auth/pin";

export interface UserRow {
  id: string;
  displayName: string;
  username: string;
  loginMethod: "PIN" | "PASSWORD";
  active: boolean;
  roleId: string | null;
  roleName: string;
  roleCode: string | null;
  loginFrom: string | null;
  loginTo: string | null;
  ownDataOnly: boolean;
  lastLoginAt: string | null;
  lockedUntil: string | null;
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
    roleId: u.roleId ?? "",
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
  roles: { id: string; name: string; code: string | null }[];
}) {
  const router = useRouter();
  const [filter, setFilter] = useState<"all" | "active" | "inactive">("all");
  const [q, setQ] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(users[0]?.id ?? null);
  const [draft, setDraft] = useState<Draft>(() => toDraft(users[0] ?? null, roles));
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
  const selected = users.find((u) => u.id === selectedId) ?? null;
  const isOwner = roles.find((r) => r.id === draft.roleId)?.code === "OWNER";

  function pick(u: UserRow | null) {
    setSelectedId(u?.id ?? null);
    setDraft(toDraft(u, roles));
    setError(null);
  }

  async function save() {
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
        await apiFetch(`/api/admin/users/${draft.id}`, { method: "PUT", body });
        toast.success(
          "Đã lưu người dùng",
          draft.secret ? "Mã đăng nhập mới có hiệu lực ngay." : undefined,
        );
      } else {
        const r = await apiFetch<{ id: string }>("/api/admin/users", { body });
        setSelectedId(r.id);
        toast.success(`Đã thêm ${draft.displayName}`);
      }
      setDraft((d) => ({ ...d, secret: "" }));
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
      await apiFetch(url, { body });
      toast.success(ok);
      router.refresh();
    } catch (e) {
      toast.error("Không làm được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const activeCount = users.filter((u) => u.active).length;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Nhân viên", "Người dùng"]}
        title="Người dùng"
        description={`${users.length} người dùng · nhân viên đăng nhập bằng tên và PIN, chủ quán dùng mật khẩu`}
        actions={
          <Button variant="primary" onClick={() => pick(null)}>
            + Thêm người dùng
          </Button>
        }
      />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_384px]">
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-3 px-5 pt-5">
            <label className="flex h-10 min-w-[220px] flex-1 items-center gap-2 rounded-[12px] border border-line-2 px-3 sm:max-w-[280px]">
              <Search size={15} className="text-subtle" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Tìm tên, tên đăng nhập"
                className="min-w-0 flex-1 bg-transparent text-sm outline-none"
              />
            </label>
            <Pills
              value={filter}
              onChange={setFilter}
              items={[
                { value: "all", label: "Tất cả" },
                { value: "active", label: "Đang dùng", count: activeCount },
                { value: "inactive", label: "Đã ngừng", count: users.length - activeCount },
              ]}
            />
          </div>
          <div className="mt-3 overflow-x-auto px-5 pb-4">
            <table className="w-full min-w-[600px] text-sm">
              <thead>
                <tr className="border-b border-line-soft text-left text-[13px] text-subtle">
                  <th className="py-2.5 font-semibold">Người dùng</th>
                  <th className="font-semibold">Vai trò</th>
                  <th className="font-semibold">Giờ được vào</th>
                  <th className="font-semibold">Lần cuối</th>
                  <th className="font-semibold">Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {list.map((u) => (
                  <tr
                    key={u.id}
                    onClick={() => pick(u)}
                    className={cn(
                      "cursor-pointer border-b border-line-soft last:border-0 hover:bg-soft",
                      u.id === selectedId && "bg-brand-50/60",
                    )}
                  >
                    <td className="py-3">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">
                          {initials(u.displayName, 1)}
                        </span>
                        <span>
                          <span className="block font-semibold">{u.displayName}</span>
                          <span className="block text-xs text-subtle">
                            {u.username} · {u.loginMethod === "PIN" ? "PIN" : "mật khẩu"}
                          </span>
                        </span>
                      </div>
                    </td>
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
              </tbody>
            </table>
            {list.length === 0 ? <Empty title="Không có người dùng phù hợp" /> : null}
          </div>
        </Card>

        <Card className="h-fit p-5">
          <h2 className="text-[17px] font-bold">
            {draft.id ? `Sửa người dùng · ${selected?.displayName ?? ""}` : "Thêm người dùng"}
          </h2>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <Field label="Tên hiển thị">
              <Input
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
            <Field label="Vai trò" hint="Mỗi người một vai trò">
              <Select
                value={draft.roleId}
                onChange={(e) => setDraft({ ...draft, roleId: e.target.value })}
              >
                {roles.map((r) => (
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
              className="col-span-2"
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
            <Field
              label="Giờ được đăng nhập từ"
              hint={
                isOwner
                  ? "Chủ quán không bị giới hạn giờ"
                  : "Để trống cả hai là không giới hạn; qua nửa đêm được, ví dụ 16:00 đến 02:00"
              }
            >
              <Input
                type="time"
                value={draft.loginFrom}
                disabled={isOwner}
                onChange={(e) => setDraft({ ...draft, loginFrom: e.target.value })}
              />
            </Field>
            <Field label="đến" hint={isOwner ? undefined : "Hết giờ thì phiên tự kết thúc"}>
              <Input
                type="time"
                value={draft.loginTo}
                disabled={isOwner}
                onChange={(e) => setDraft({ ...draft, loginTo: e.target.value })}
              />
            </Field>
          </div>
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
          <div className="mt-5 flex flex-wrap items-center gap-2">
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
            <Button variant="primary" className="ml-auto" loading={busy} onClick={save}>
              {draft.id ? "Lưu" : "Thêm"}
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
