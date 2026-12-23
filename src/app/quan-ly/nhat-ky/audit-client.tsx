"use client";

import { BranchName } from "@/components/admin/branch-scope";
import { ExportLink } from "@/components/admin/export-link";
import { Chip, Find } from "@/components/crm/common";
import { Grid } from "@/components/admin/data-table";
import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, Empty } from "@/components/ui/card";
import { Select } from "@/components/ui/field";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi, useBranchScope } from "@/lib/client/branch-scope";
import { ACTION_CATEGORIES, actionLabel, describeValue } from "@/modules/audit/labels";
import { formatShortDate, formatTime } from "@/lib/format";
import { cn } from "@/lib/cn";
import { toast } from "@/components/ui/toast";

interface Row {
  id: string;
  branchId: string;
  createdAt: string;
  userName: string | null;
  deviceName: string | null;
  action: string;
  entityLabel: string | null;
  entityId: string | null;
  before: unknown;
  after: unknown;
  reason: string | null;
  approvedByName: string | null;
  sensitive: boolean;
}

type Range = "today" | "7d" | "30d" | "all";

function rangeStart(r: Range): string | undefined {
  if (r === "all") return undefined;
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  if (r === "7d") d.setDate(d.getDate() - 6);
  if (r === "30d") d.setDate(d.getDate() - 29);
  return d.toISOString();
}

export function AuditClient({
  users,
}: {
  users: { id: string; displayName: string; branchIds: string[] }[];
}) {
  const apiFetch = useBranchApi();
  const { all, options, nameOf } = useBranchScope();
  // Đang xem tất cả chi nhánh: nhật ký của mọi nơi chung một bảng, mỗi dòng ghi chi nhánh
  const merged = all && options.length > 1;
  const [q, setQ] = useState("");
  const [range, setRange] = useState<Range>("today");
  const [userId, setUserId] = useState("");
  const [category, setCategory] = useState("");
  const [sensitive, setSensitive] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const params = useCallback(
    (extra: Record<string, string> = {}) => {
      const p = new URLSearchParams();
      const from = rangeStart(range);
      if (from) p.set("from", from);
      if (userId) p.set("userId", userId);
      if (category) p.set("category", category);
      if (sensitive) p.set("sensitive", "1");
      if (q.trim()) p.set("q", q.trim());
      for (const [k, v] of Object.entries(extra)) p.set(k, v);
      return p.toString();
    },
    [range, userId, category, sensitive, q],
  );

  const load = useCallback(
    async (more = false) => {
      setLoading(true);
      try {
        const r = await apiFetch<{ rows: Row[]; nextCursor: string | null }>(
          `/api/admin/audit?${params(more && cursor ? { cursor } : {})}`,
        );
        setRows((old) => (more ? [...old, ...r.rows] : r.rows));
        setCursor(r.nextCursor);
      } catch (e) {
        toast.error("Không tải được nhật ký", errorMessage(e));
      } finally {
        setLoading(false);
      }
    },
    [params, cursor, apiFetch],
  );

  useEffect(() => {
    const t = setTimeout(() => void load(false), q ? 300 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, userId, category, sensitive, q]);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Hệ thống", "Nhật ký thao tác"]}
        title="Nhật ký thao tác"
        description="Ghi lại ai làm gì, lúc nào, trên thiết bị nào, trước và sau. Không ai sửa hoặc xóa được."
        actions={
          <ExportLink href={`/api/admin/audit?${params({ export: "xlsx" })}`}>Xuất file</ExportLink>
        }
      />
      <Card className="overflow-hidden">
        <div className="admin-filters px-5 pt-5">
          <Find q={q} set={setQ} hint="Tìm đối tượng, mã đơn" />
          {(
            [
              ["today", "Hôm nay"],
              ["7d", "7 ngày"],
              ["30d", "30 ngày"],
              ["all", "Tất cả"],
            ] as [Range, string][]
          ).map(([v, l]) => (
            <Chip key={v} active={range === v} onClick={() => setRange(v)}>
              {l}
            </Chip>
          ))}
          <Select value={userId} onChange={(e) => setUserId(e.target.value)} className="w-auto">
            <option value="">Người: tất cả</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.displayName}
                {merged
                  ? ` · ${
                      u.branchIds.length === 1
                        ? nameOf(u.branchIds[0])
                        : `${u.branchIds.length} chi nhánh`
                    }`
                  : ""}
              </option>
            ))}
          </Select>
          <Select value={category} onChange={(e) => setCategory(e.target.value)} className="w-auto">
            <option value="">Loại: tất cả</option>
            {ACTION_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
          <Chip active={sensitive} onClick={() => setSensitive((s) => !s)}>
            Chỉ thao tác nhạy cảm
          </Chip>
        </div>
        <div className="mt-3 min-w-0 pb-4">
          <Grid
            labels={[
              "Giờ",
              ...(merged ? ["Chi nhánh"] : []),
              "Người",
              "Thiết bị",
              "Thao tác",
              "Đối tượng",
              "Trước",
              "Sau",
              "Lý do, người duyệt",
            ]}
          >
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-line-soft align-top last:border-0">
                <td className="num py-3 whitespace-nowrap">
                  {formatTime(r.createdAt)}
                  {range !== "today" ? (
                    <span className="block text-xs text-subtle">
                      {formatShortDate(r.createdAt)}
                    </span>
                  ) : null}
                </td>
                {merged ? (
                  <td className="py-3">
                    <BranchName id={r.branchId} />
                  </td>
                ) : null}
                <td className="py-3 font-semibold">{r.userName ?? "—"}</td>
                <td className="py-3 text-subtle">{r.deviceName ?? "—"}</td>
                <td className={cn("py-3", r.sensitive && "font-medium text-danger-700")}>
                  {actionLabel(r.action)}
                </td>
                <td className="py-3">{r.entityLabel ?? r.entityId ?? "—"}</td>
                <td className="sm:max-w-[220px] wrap-anywhere py-3 text-subtle">
                  {describeValue(r.before)}
                </td>
                <td className="sm:max-w-[220px] wrap-anywhere py-3">{describeValue(r.after)}</td>
                <td className="py-3 text-subtle">
                  {[r.reason, r.approvedByName ? `${r.approvedByName} duyệt bằng PIN` : null]
                    .filter(Boolean)
                    .join(" · ") || ""}
                </td>
              </tr>
            ))}
          </Grid>
          {!loading && rows.length === 0 ? (
            <Empty title="Không có thao tác nào trong khoảng này" />
          ) : null}
          {cursor ? (
            <div className="mt-4 flex justify-center">
              <Button loading={loading} onClick={() => load(true)}>
                Xem thêm
              </Button>
            </div>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
