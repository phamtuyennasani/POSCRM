"use client";

import { useCallback, useEffect, useState } from "react";
import { Search, Download } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, Empty } from "@/components/ui/card";
import { Select } from "@/components/ui/field";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { ACTION_CATEGORIES, actionLabel, describeValue } from "@/modules/audit/labels";
import { formatShortDate, formatTime } from "@/lib/format";
import { cn } from "@/lib/cn";
import { toast } from "@/components/ui/toast";

interface Row {
  id: string;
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

export function AuditClient({ users }: { users: { id: string; displayName: string }[] }) {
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
    [params, cursor],
  );

  useEffect(() => {
    const t = setTimeout(() => void load(false), q ? 300 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, userId, category, sensitive, q]);

  const chip = (active: boolean) =>
    cn(
      "h-9 rounded-full border px-3.5 text-[13px] font-semibold whitespace-nowrap",
      active ? "border-brand-950 bg-brand-950 text-white" : "border-line-2 bg-white hover:bg-sunk",
    );

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Hệ thống", "Nhật ký thao tác"]}
        title="Nhật ký thao tác"
        description="Ghi lại ai làm gì, lúc nào, trên thiết bị nào, trước và sau. Không ai sửa hoặc xóa được."
        actions={
          <a
            href={`/api/admin/audit?${params({ export: "xlsx" })}`}
            className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-line-2 bg-white px-3.5 text-sm font-semibold hover:bg-sunk"
          >
            <Download size={16} />
            Xuất file
          </a>
        }
      />
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 px-5 pt-5">
          <label className="flex h-10 min-w-[220px] flex-1 items-center gap-2 rounded-[12px] border border-line-2 px-3 sm:max-w-[260px]">
            <Search size={15} className="text-subtle" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Tìm đối tượng, mã đơn"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none"
            />
          </label>
          {(
            [
              ["today", "Hôm nay"],
              ["7d", "7 ngày"],
              ["30d", "30 ngày"],
              ["all", "Tất cả"],
            ] as [Range, string][]
          ).map(([v, l]) => (
            <button key={v} className={chip(range === v)} onClick={() => setRange(v)}>
              {l}
            </button>
          ))}
          <Select
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            className="h-9 w-auto rounded-full text-[13px] font-semibold"
          >
            <option value="">Người: tất cả</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.displayName}
              </option>
            ))}
          </Select>
          <Select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="h-9 w-auto rounded-full text-[13px] font-semibold"
          >
            <option value="">Loại: tất cả</option>
            {ACTION_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
          <button className={chip(sensitive)} onClick={() => setSensitive((s) => !s)}>
            Chỉ thao tác nhạy cảm
          </button>
        </div>
        <div className="mt-3 overflow-x-auto px-5 pb-5">
          <table className="w-full min-w-[960px] text-sm">
            <thead>
              <tr className="border-b border-line-soft text-left text-[13px] text-subtle">
                <th className="py-2.5 font-semibold">Giờ</th>
                <th className="font-semibold">Người</th>
                <th className="font-semibold">Thiết bị</th>
                <th className="font-semibold">Thao tác</th>
                <th className="font-semibold">Đối tượng</th>
                <th className="font-semibold">Trước</th>
                <th className="font-semibold">Sau</th>
                <th className="font-semibold">Lý do, người duyệt</th>
              </tr>
            </thead>
            <tbody>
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
                  <td className="py-3 font-semibold">{r.userName ?? "—"}</td>
                  <td className="py-3 text-subtle">{r.deviceName ?? "—"}</td>
                  <td className={cn("py-3", r.sensitive && "font-medium text-danger-700")}>
                    {actionLabel(r.action)}
                  </td>
                  <td className="py-3">{r.entityLabel ?? r.entityId ?? "—"}</td>
                  <td className="max-w-[220px] py-3 text-subtle">{describeValue(r.before)}</td>
                  <td className="max-w-[220px] py-3">{describeValue(r.after)}</td>
                  <td className="py-3 text-subtle">
                    {[r.reason, r.approvedByName ? `${r.approvedByName} duyệt bằng PIN` : null]
                      .filter(Boolean)
                      .join(" · ") || ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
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
