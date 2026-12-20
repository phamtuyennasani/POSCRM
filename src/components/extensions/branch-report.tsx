"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import { DateInput } from "@/components/admin/date-input";
import { Grid } from "@/components/admin/data-table";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
import { Card, Stat, Empty, Notice } from "@/components/ui/card";
import { Find } from "@/components/crm/common";
import { formatDayKey, formatQty, formatVnd as vnd } from "@/lib/format";
import { matchesSearch } from "@/lib/text";
import { cn } from "@/lib/cn";
import { addDays } from "@/modules/reports/shared";
import type { branchDesk } from "@/modules/extensions/branches";
type Data = Awaited<ReturnType<typeof branchDesk>>;
type Props = Pick<Data, "branches" | "scope" | "day" | "to" | "report" | "branchId"> & {
  onMove: (id: string) => void;
};
const tabs = ["Doanh thu", "Lịch hẹn", "Tồn kho", "Nhân viên"] as const;
type Tab = (typeof tabs)[number];

function Filters({
  branches,
  scope,
  day,
  to,
}: {
  branches: Data["branches"];
  scope: string;
  day: string;
  to: string;
}) {
  const router = useRouter();
  const [pending, transition] = useTransition();
  const [from, start] = useState(day);
  const [end, finish] = useState(to);
  function show(id: string, first: string, last: string) {
    const q = new URLSearchParams({ scope: id, day: first, to: last });
    transition(() => {
      if (scope === id && day === first && to === last) router.refresh();
      else router.replace("/quan-ly/chi-nhanh?" + q, { scroll: false });
    });
  }
  return (
    <form
      className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(140px,165px)_minmax(140px,165px)_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        show(scope, from, end);
      }}
    >
      <Field className="col-span-2 sm:col-span-1" label="Xem số liệu">
        <Select disabled={pending} value={scope} onChange={(e) => show(e.target.value, day, to)}>
          <option value="all">Tất cả chi nhánh</option>
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name} · {b.code}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Từ ngày">
        <DateInput
          required
          value={from}
          onChange={(e) => {
            const next = e.currentTarget.value;
            if (next && (from === end || end < next || end > addDays(next, 365))) finish(next);
            start(next);
          }}
        />
      </Field>
      <Field label="Đến ngày">
        <DateInput
          required
          value={end}
          min={from}
          max={from ? addDays(from, 365) : undefined}
          onChange={(e) => finish(e.currentTarget.value)}
        />
      </Field>
      <Button className="col-span-2 sm:col-span-1" loading={pending} type="submit">
        {!pending && <RefreshCw size={15} aria-hidden />}
        {from === day && end === to ? "Làm mới" : "Xem"}
      </Button>
    </form>
  );
}

type Stock = Data["report"]["inventory"][number];
function combine(items: Stock[]) {
  const groups = new Map<string, Stock>();
  for (const item of items) {
    const key = JSON.stringify([
      item.code.toUpperCase(),
      item.name.trim().toLowerCase(),
      item.unit.trim().toLowerCase(),
    ]);
    const prior = groups.get(key);
    if (!prior) groups.set(key, { ...item });
    else {
      prior.qty += item.qty;
      prior.value += item.value;
      prior.min += item.min;
      prior.low = prior.qty <= 0 || prior.qty < prior.min;
    }
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

export function BranchReport({ branches, scope, day, to, report, branchId, onMove }: Props) {
  const [tab, view] = useState<Tab>("Doanh thu");
  const [q, search] = useState("");
  const [mode, stockMode] = useState("branch");
  const [limit, more] = useState(30);
  const all = scope === "all",
    combined = all && mode === "sum";
  const names = new Map(branches.map((b) => [b.id, b.name]));
  const total = report.totals;
  const period = day === to ? formatDayKey(day) : formatDayKey(day) + " – " + formatDayKey(to);
  const pick = (t: Tab) => {
    view(t);
    search("");
    more(30);
  };
  const results = report.appointments.filter((r) =>
    matchesSearch([r.name, r.phone, r.table, names.get(r.branchId)].join(" "), q),
  );
  const stock = (combined ? combine(report.inventory) : report.inventory).filter(
    (r) =>
      (mode !== "low" || r.low) &&
      matchesSearch([r.code, r.name, combined ? "" : names.get(r.branchId)].join(" "), q),
  );
  const people = report.staff.filter((r) =>
    matchesSearch([r.name, r.username, r.title, r.role, names.get(r.branchId)].join(" "), q),
  );
  const count =
    tab === "Lịch hẹn"
      ? results.length
      : tab === "Tồn kho"
        ? stock.length
        : tab === "Nhân viên"
          ? people.length
          : 0;
  const title = all ? "Tất cả chi nhánh" : names.get(scope);
  return (
    <>
      <Filters key={[scope, day, to].join("/")} {...{ branches, scope, day, to }} />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat
          tone="brand"
          label="Doanh thu sau hoàn"
          value={vnd(total.net)}
          hint={total.orders + " hóa đơn · Hoàn " + vnd(total.refunded)}
        />
        <Stat
          label="Lịch hẹn chờ đón"
          value={total.bookings}
          hint={total.guests + " khách đặt bàn"}
        />
        <Stat
          label="Giá trị tồn hiện tại"
          value={vnd(total.stockValue)}
          hint={total.low ? total.low + " mặt hàng cần bổ sung" : "Đủ mức tồn tối thiểu"}
        />
        <Stat
          label="Nhân viên"
          value={total.employees}
          hint={report.rows.length + " chi nhánh · Không tính admin"}
        />
      </div>
      <Card className="min-w-0 overflow-hidden">
        <div className="grid grid-cols-2 gap-1 border-b border-line px-3 pt-3 sm:flex sm:gap-5 sm:px-5">
          {tabs.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={t === tab}
              onClick={() => pick(t)}
              className={cn(
                "border-b-2 px-2 py-3 text-sm font-semibold",
                t === tab
                  ? "border-brand-700 text-brand-700"
                  : "border-transparent text-subtle hover:text-ink",
              )}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div>
            <h2 className="font-semibold">{title}</h2>
            <p className="mt-1 text-[13px] text-subtle">
              {tab === "Doanh thu"
                ? "Ngày bán " + period + " · Theo giờ chốt ngày từng cơ sở"
                : tab === "Lịch hẹn"
                  ? "Ngày khách đến " + period + " · Chỉ hiện lịch chờ nhận bàn"
                  : tab === "Tồn kho"
                    ? combined
                      ? "Cộng các dòng cùng mã, tên và đơn vị tính."
                      : "Số dư kho hiện tại theo sổ nhập, xuất."
                    : report.staff.some((p) => p.multiAssigned)
                      ? "Mỗi phân công có một dòng. Tổng nhân viên chỉ tính mỗi người một lần."
                      : "Danh sách hiện tại, gồm cả nhân viên chưa có tài khoản."}
            </p>
          </div>
          {tab !== "Doanh thu" && (
            <div className="flex max-w-full flex-wrap items-center gap-2">
              {tab === "Tồn kho" && (
                <Select
                  className="w-auto"
                  aria-label="Chế độ tồn kho"
                  value={combined ? "sum" : mode === "low" ? "low" : "branch"}
                  onChange={(e) => {
                    stockMode(e.target.value);
                    more(30);
                  }}
                >
                  <option value="branch">Theo chi nhánh</option>
                  {all && <option value="sum">Cộng theo mã</option>}
                  <option value="low">Cần bổ sung</option>
                </Select>
              )}
              <Find
                q={q}
                set={(s) => {
                  search(s);
                  more(30);
                }}
                hint={
                  tab === "Lịch hẹn"
                    ? "Tìm khách, số điện thoại"
                    : tab === "Tồn kho"
                      ? "Tìm mã, tên nguyên liệu"
                      : "Tìm tên, tài khoản"
                }
              />
            </div>
          )}
        </div>

        {tab === "Doanh thu" && (
          <Grid
            labels={[
              "Chi nhánh",
              "Hóa đơn",
              "Doanh thu",
              "Hoàn tiền",
              "Sau hoàn",
              "Lịch hẹn",
              "Giá trị tồn",
            ]}
            numeric={[1, 2, 3, 4, 5, 6]}
          >
            {[...report.rows, ...(report.rows.length > 1 ? [{ branchId: "", ...total }] : [])].map(
              (r) => (
                <tr
                  key={r.branchId}
                  className={!r.branchId ? "bg-brand-50 font-semibold" : undefined}
                >
                  <td className="font-semibold">
                    {r.branchId ? names.get(r.branchId) : "Tổng cộng"}
                  </td>
                  <td>{r.orders}</td>
                  <td>{vnd(r.gross)}</td>
                  <td>{vnd(r.refunded)}</td>
                  <td className="font-semibold text-brand-800">{vnd(r.net)}</td>
                  <td>{r.bookings}</td>
                  <td>{vnd(r.stockValue)}</td>
                </tr>
              ),
            )}
          </Grid>
        )}
        {tab === "Tồn kho" && total.pending > 0 && (
          <Notice className="mx-5 mb-4">
            Có {total.pending} đơn chờ ghi sổ kho. Số tồn sẽ thay đổi khi xử lý xong.
          </Notice>
        )}
        {tab !== "Doanh thu" && count === 0 && (
          <Empty
            title={
              q
                ? "Không có kết quả phù hợp"
                : tab === "Lịch hẹn"
                  ? "Không có lịch chờ nhận bàn trong kỳ"
                  : tab === "Nhân viên"
                    ? "Chưa có nhân viên"
                    : mode === "low"
                      ? "Không có mặt hàng cần bổ sung"
                      : "Kho chưa có nguyên liệu"
            }
          />
        )}
        {tab === "Lịch hẹn" && count > 0 && (
          <Grid
            labels={["Giờ đến", "Khách hàng", "Chi nhánh", "Vị trí", "Số khách", "Đã cọc"]}
            numeric={[4, 5]}
          >
            {results.slice(0, limit).map((r) => (
              <tr key={r.id}>
                <td>
                  <b>{r.time}</b>
                  {day !== to && <div className="text-xs text-subtle">{r.date}</div>}
                </td>
                <td>
                  <span className="font-semibold">{r.name}</span>
                  <div className="text-xs text-subtle">{r.phone}</div>
                </td>
                <td>{names.get(r.branchId)}</td>
                <td>{r.table}</td>
                <td>{r.guests}</td>
                <td>{r.deposit ? vnd(r.deposit) : "Chưa cọc"}</td>
              </tr>
            ))}
          </Grid>
        )}
        {tab === "Tồn kho" && count > 0 && (
          <Grid
            labels={[
              "Nguyên liệu",
              ...(!combined ? ["Chi nhánh"] : []),
              "Đơn vị",
              "Tối thiểu",
              "Đang tồn",
              "Giá trị",
            ]}
            numeric={combined ? [2, 3, 4] : [3, 4, 5]}
          >
            {stock.slice(0, limit).map((r) => (
              <tr key={r.id}>
                <td>
                  <span className="font-semibold">{r.name}</span>
                  <div className="text-xs text-subtle">{r.code}</div>
                </td>
                {!combined && <td>{names.get(r.branchId)}</td>}
                <td>{r.unit}</td>
                <td>{formatQty(r.min)}</td>
                <td className={cn("font-semibold", r.low && "text-danger-700")}>
                  {formatQty(r.qty)}
                  {r.low && <div className="text-xs font-normal">Cần bổ sung</div>}
                </td>
                <td>{vnd(r.value)}</td>
              </tr>
            ))}
          </Grid>
        )}
        {tab === "Nhân viên" && count > 0 && (
          <Grid labels={["Nhân viên", "Chi nhánh", "Chức vụ", "Tài khoản", "Thao tác"]}>
            {people.slice(0, limit).map((p) => (
              <tr key={p.branchId + "-" + p.id}>
                <td className="font-semibold">{p.name}</td>
                <td>{names.get(p.branchId)}</td>
                <td>
                  {p.title}
                  {p.role && p.title !== p.role && (
                    <div className="text-xs text-subtle">{p.role}</div>
                  )}
                </td>
                <td>
                  {p.username ?? "Chưa có"}
                  {!p.active && " · Đã ngừng"}
                  {p.multiAssigned && (
                    <div className="text-xs font-medium text-warn-900">Cần chọn một chi nhánh</div>
                  )}
                </td>
                <td>
                  {p.active && p.branchId === branchId && branches.length > 1 ? (
                    <Button size="sm" onClick={() => onMove(p.id)}>
                      Chuyển <ArrowUpRight size={15} />
                    </Button>
                  ) : p.branchId !== branchId ? (
                    <span className="text-xs text-subtle">Chỉ xem</span>
                  ) : (
                    "—"
                  )}
                </td>
              </tr>
            ))}
          </Grid>
        )}
        {tab !== "Doanh thu" && count > limit && (
          <div className="flex justify-center border-t border-line p-3">
            <Button onClick={() => more(limit + 30)}>
              Xem thêm · {limit}/{count}
            </Button>
          </div>
        )}
      </Card>
    </>
  );
}
