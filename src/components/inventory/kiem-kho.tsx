"use client";
import { DateInput } from "@/components/admin/date-input";
import { useState } from "react";
import { PageHeader } from "@/components/admin/page-header";
import { Card, CardHeader, Empty, Notice } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { formatDayKey } from "@/lib/format";
import { useUnsaved } from "@/lib/client/branch-scope";
import { matchesSearch } from "@/lib/text";
import { toMilli } from "@/lib/quantity";
import { mulRatio } from "@/lib/money";
import {
  Grid,
  Find,
  Chip,
  Stats,
  Pending,
  qty,
  vnd,
  signed,
  useCommand,
  type Data,
} from "./common";

export function Counts({ d }: { d: Data }) {
  const [q, setQ] = useState(""),
    [filter, setFilter] = useState(0),
    [id, select] = useState(""),
    [day, setDay] = useState(d.today);
  const [actual, set] = useState<Record<string, string>>({});
  const [edited, setEdited] = useState(false);
  const { busy, save } = useCommand();
  // Số đã đếm mà chưa lưu: đổi chi nhánh thì hỏi lại, vì phiếu kiểm là của một kho
  useUnsaved(edited);
  const doc = d.counts.find((c) => c.id === id);
  const rows = d.ingredients.map((i) => {
    let n: number | null = null,
      invalid = false;
    const old = doc?.items.find((l) => l.ingredientId === i.id);
    if (actual[i.id])
      try {
        n = toMilli(actual[i.id]);
        invalid = n < 0;
      } catch {
        invalid = true;
      }
    const expected = doc && !doc.draft && old ? old.expected : i.qty;
    const diff = n === null ? 0 : n - expected;
    return {
      i,
      expected,
      n,
      diff,
      value: doc && !doc.draft && old ? old.varianceValue : mulRatio(i.cost, diff, 1000),
      invalid,
    };
  });
  const lines = rows
    .filter((r) => r.n !== null)
    .map((r) => ({
      ingredientId: r.i.id,
      actual: r.n,
      expected: day === d.today ? r.expected : undefined,
    }));
  const disabled = !lines.length || rows.some((r) => r.invalid) || !!d.pending;
  const readonly = !!doc && !doc.draft;
  function pick(c?: Data["counts"][number]) {
    select(c?.id ?? "");
    setDay(c?.day ?? d.today);
    set(Object.fromEntries((c?.items ?? []).map((i) => [i.ingredientId, String(i.actual / 1000)])));
    setEdited(false);
    setFilter(0);
    setQ("");
  }
  async function send(draft: boolean) {
    if (await save({ op: "count", draft, lines, replaceId: id || undefined, day })) pick();
  }
  return (
    <div className="space-y-5">
      <PageHeader
        title="Kiểm kho"
        crumbs={["Kho", "Kiểm kho"]}
        description={
          doc
            ? doc.code + (doc.draft ? " · Đang kiểm" : " · Đã cân bằng")
            : "Phiếu kiểm mới · Chỉ những dòng có số đếm được cân bằng"
        }
        actions={
          <>
            {doc && <Button onClick={() => pick()}>+ Phiếu mới</Button>}
            {!readonly && (
              <>
                {d.access.admin && (
                  <DateInput
                    aria-label="Ngày kiểm kho"

                    className="w-[164px]"
                    required
                    value={day}
                    max={d.today}
                    onChange={(v) => v && setDay(v)}
                  />
                )}
                <Button disabled={disabled} loading={busy} onClick={() => void send(true)}>
                  Lưu tạm
                </Button>
                <Button
                  disabled={disabled}
                  loading={busy}
                  variant="primary"
                  onClick={() => void send(false)}
                >
                  Cân bằng kho
                </Button>
              </>
            )}
          </>
        }
      />
      <Pending d={d} />
      <Stats
        rows={[
          ["Đã đếm", lines.length + " / " + rows.length],
          ["Chênh lệch giảm", vnd(rows.reduce((s, r) => s + Math.min(r.value, 0), 0))],
          ["Chênh lệch tăng", vnd(rows.reduce((s, r) => s + Math.max(r.value, 0), 0))],
          ["Lần kiểm trước", d.counts.find((c) => !c.draft)?.day ?? "—"],
        ]}
      />
      <Card className="space-y-3 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Find q={q} set={setQ} hint="Tìm nguyên liệu" />
          {["Tất cả", "Có chênh lệch", "Chưa đếm"].map((s, k) => (
            <Chip key={s} active={filter === k} onClick={() => setFilter(k)}>
              {s}
            </Chip>
          ))}
        </div>
        {rows.length ? (
          <Grid
            numeric={[1, 2, 3, 4]}
            labels={["Nguyên liệu", "Tồn trên sổ", "Đếm thực tế", "Chênh lệch", "Giá trị chênh"]}
          >
            {rows
              .filter(
                (r) =>
                  matchesSearch(r.i.name + " " + r.i.code, q) &&
                  [true, !!r.diff, r.n === null][filter] &&
                  (!readonly || r.n !== null),
              )
              .map(({ i, expected, diff, n, value, invalid }) => (
                <tr key={i.id}>
                  <td className="font-semibold">{i.name}</td>
                  <td>
                    {qty(expected)} {i.unit}
                  </td>
                  <td>
                    <Input
                      className="w-28!"
                      aria-label={"Đếm " + i.name}
                      readOnly={readonly}
                      type="number"
                      step=".001"
                      min={0}
                      value={actual[i.id] ?? ""}
                      onChange={(e) => {
                        set({ ...actual, [i.id]: e.target.value });
                        setEdited(true);
                      }}
                      placeholder="Chưa đếm"
                    />
                  </td>
                  <td
                    className={
                      diff < 0 || invalid ? "text-danger-700" : diff > 0 ? "text-brand-700" : ""
                    }
                  >
                    {invalid ? "Số lượng chưa hợp lệ" : n === null ? "—" : qty(diff) + " " + i.unit}
                  </td>
                  <td>{n === null ? "—" : signed(value)}</td>
                </tr>
              ))}
          </Grid>
        ) : (
          <Empty title="Chưa có nguyên liệu để kiểm kê" />
        )}
        <Notice>
          {day !== d.today && !readonly
            ? "Số trên màn hình là tồn hiện tại. Phiếu ghi lùi ngày sẽ cân bằng theo tồn cuối ngày đã chọn."
            : "Cân bằng kho ghi phần chênh lệch vào sổ. Để trống nguyên liệu chưa đếm."}
        </Notice>
      </Card>
      <Card>
        <CardHeader title="Phiếu kiểm kho" />
        <div className="flex flex-wrap gap-2 p-4">
          {d.counts.map((c) => (
            <Button
              key={c.id}
              aria-pressed={c.id === id}
              className="h-auto min-h-11 max-w-full flex-wrap justify-start gap-x-2 gap-y-1 py-2 text-left whitespace-normal"
              variant={c.id === id ? "dark" : "outline"}
              onClick={() => pick(c)}
            >
              <span>{c.code}</span>
              <span className="num">{formatDayKey(c.day)}</span>
              <span className="text-xs">{c.draft ? "Tạm" : "Đã cân bằng"}</span>
            </Button>
          ))}
          {!d.counts.length && (
            <span className="text-sm text-muted">Chưa có phiếu trong tháng.</span>
          )}
        </div>
      </Card>
    </div>
  );
}
