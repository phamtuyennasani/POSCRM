"use client";
import { DateInput } from "@/components/admin/date-input";
import { useConfirm } from "@/components/ui/confirm";

import { memo, useCallback, useMemo, useState } from "react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, Empty, Notice } from "@/components/ui/card";
import { Checkbox, Field, Input, Select, Switch } from "@/components/ui/field";
import { MultiChips } from "@/components/ui/chips";
import { MoneyInput } from "@/components/ui/money-input";
import { PercentInput } from "@/components/ui/percent-input";
import { toast } from "@/components/ui/toast";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/format";
import { mulRatio } from "@/lib/money";
import { matchesSearch } from "@/lib/text";
import type { PriceListPage } from "@/modules/price-lists/price-lists";
import {
  applyFormula,
  FORMULA_STEPS,
  mayOverlap,
  MISMATCH_LABEL,
  scopeText,
  timeMismatch,
  WEEKDAY_LABEL,
  WEEKDAY_ORDER,
  type PriceFormula,
  type PriceListScope,
  type PriceRow,
} from "@/modules/price-lists/shared";
import { ChannelsCard } from "./channels-card";

type Cells = Record<string, number | null>;

const NEW = "new";
const blank: PriceListScope = {
  id: NEW,
  name: "",
  dateFrom: null,
  dateTo: null,
  weekdays: [],
  timeFrom: null,
  timeTo: null,
  customerGroupIds: [],
  areaIds: [],
  channelIds: [],
  active: true,
};
const scopeOf = (l: PriceListScope): PriceListScope => ({
  id: l.id,
  name: l.name,
  dateFrom: l.dateFrom,
  dateTo: l.dateTo,
  weekdays: l.weekdays,
  timeFrom: l.timeFrom,
  timeTo: l.timeTo,
  customerGroupIds: l.customerGroupIds ?? [],
  areaIds: l.areaIds,
  channelIds: l.channelIds,
  active: l.active,
});

// Trang "Kênh bán, bảng giá" (2.6.1 đến 2.6.3, KE-HOACH 5.3)
export function PriceListsClient({ initial }: { initial: PriceListPage }) {
  const ask = useConfirm();
  const [data, setData] = useState(initial);
  const first = initial.lists[0];
  const [draft, setDraft] = useState<PriceListScope | null>(first ? scopeOf(first) : null);
  const [cells, setCells] = useState<Cells>({});
  const [busy, setBusy] = useState(false);

  const { lists, channels, areas, rows, now } = data;
  const saved = draft ? (lists.find((l) => l.id === draft.id) ?? null) : null;
  const names = useMemo(
    () => ({
      area: (id: string) => areas.find((a) => a.id === id)?.name ?? "khu đã xóa",
      channel: (id: string) => channels.find((c) => c.id === id)?.name ?? "kênh đã xóa",
    }),
    [areas, channels],
  );

  const changedCells = useMemo(() => {
    if (!draft) return [];
    const own = new Map(rows.map((r) => [r.targetId, r.prices[draft.id] ?? null]));
    return Object.entries(cells).filter(([id, v]) => own.has(id) && own.get(id) !== v);
  }, [cells, rows, draft]);
  const scopeDirty =
    !!draft && (!saved || JSON.stringify(scopeOf(saved)) !== JSON.stringify(draft));
  const dirty = scopeDirty || changedCells.length > 0;
  const dineInId = channels.find((c) => c.kind === "DINE_IN")?.id ?? null;
  const overlaps = draft
    ? lists.filter((l) => l.id !== draft.id && mayOverlap(draft, l, dineInId))
    : [];
  const draftChannels = channels.filter((c) => draft?.channelIds.includes(c.id));
  const onlyApp = draftChannels.length === 1 && draftChannels[0].kind === "APP";
  const hasApp = draftChannels.some((c) => c.kind === "APP");

  const reload = useCallback(async () => {
    const next = await apiFetch<PriceListPage>("/api/admin/price-lists");
    setData(next);
    return next;
  }, []);

  async function open(l: PriceListScope | null) {
    if (l?.id === draft?.id) return;
    if (
      dirty &&
      !(await ask({
        title: "Bỏ thay đổi chưa lưu?",
        message: `Bảng giá đang mở có thay đổi chưa lưu. Nếu tiếp tục, các thay đổi đó sẽ bị mất.`,
        action: "Bỏ thay đổi",
        danger: true,
      }))
    )
      return;
    setDraft(l ? scopeOf(l) : null);
    setCells({});
  }

  async function save() {
    if (!draft) return;
    setBusy(true);
    try {
      let id = draft.id;
      if (scopeDirty) {
        const { id: _id, ...body } = draft;
        const r = await apiFetch<{ id: string }>(
          saved ? `/api/admin/price-lists/${_id}` : "/api/admin/price-lists",
          { method: saved ? "PUT" : "POST", body },
        );
        id = r.id;
        // Bảng mới đã tạo: lỗi lưu giá phía sau thì lần bấm Lưu kế tiếp không tạo thêm bảng nữa
        if (!saved) {
          await reload();
          setDraft({ ...draft, id });
        }
      }
      if (changedCells.length)
        await apiFetch(`/api/admin/price-lists/${id}/prices`, {
          method: "PUT",
          body: { items: changedCells.map(([targetId, price]) => ({ targetId, price })) },
        });
      const next = await reload();
      const l = next.lists.find((x) => x.id === id);
      setDraft(l ? scopeOf(l) : null);
      setCells({});
      toast.success("Đã lưu bảng giá", "Áp dụng cho món gọi từ bây giờ; món đã gọi giữ giá cũ.");
    } catch (e) {
      toast.error("Chưa lưu được bảng giá", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!saved) return open(null);
    if (
      !(await ask({
        title: "Xóa bảng giá?",
        message: `Xóa “${saved.name}” và ${saved.itemCount} giá riêng. Món đã gọi giữ nguyên giá.`,
        action: "Xóa bảng giá",
        danger: true,
      }))
    )
      return;
    setBusy(true);
    try {
      await apiFetch(`/api/admin/price-lists/${saved.id}`, { method: "DELETE" });
      const next = await reload();
      setDraft(next.lists[0] ? scopeOf(next.lists[0]) : null);
      setCells({});
      toast.success("Đã xóa bảng giá");
    } catch (e) {
      toast.error("Không xóa được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Thực đơn", "Kênh bán, bảng giá"]}
        title="Kênh bán, bảng giá"
        description="Giá theo khung giờ, khu vực hoặc kênh. Đúng một bảng khớp thì thu ngân tự áp; món không có giá riêng bán theo giá niêm yết."
        actions={
          <Button variant="primary" onClick={() => open(blank)} data-testid="them-bang-gia">
            + Thêm bảng giá
          </Button>
        }
      />
      <div className="grid items-start gap-5 xl:grid-cols-[320px_minmax(0,1fr)]">
        <div className="flex flex-col gap-5">
          <Card className="p-3">
            <div className="flex flex-col gap-1.5" data-testid="ds-bang-gia">
              {lists.map((l) => {
                const why = timeMismatch(l, now);
                return (
                  <button
                    key={l.id}
                    type="button"
                    aria-pressed={draft?.id === l.id}
                    onClick={() => open(l)}
                    className={cn(
                      "rounded-[12px] border px-3.5 py-3 text-left",
                      draft?.id === l.id
                        ? "border-brand-700 bg-brand-50"
                        : "border-transparent hover:bg-sunk",
                    )}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{l.name}</span>
                      <Badge tone={why ? (why === "inactive" ? "gray" : "amber") : "green"}>
                        {why ? MISMATCH_LABEL[why] : "Đang áp dụng"}
                      </Badge>
                    </span>
                    <span className="mt-0.5 block text-[13px] text-subtle">
                      {scopeText(l, names)}
                    </span>
                    <span className="block text-[13px] text-subtle">{l.itemCount} giá riêng</span>
                  </button>
                );
              })}
              {draft?.id === NEW ? (
                <div className="rounded-[12px] border border-brand-700 bg-brand-50 px-3.5 py-3 font-semibold">
                  {draft.name || "Bảng giá mới"}
                  <span className="block text-[13px] font-normal text-subtle">Chưa lưu</span>
                </div>
              ) : null}
              {lists.length === 0 && draft?.id !== NEW ? (
                <Empty title="Chưa có bảng giá">Mọi món đang bán theo giá niêm yết.</Empty>
              ) : null}
            </div>
          </Card>
          <ChannelsCard
            channels={channels}
            onSaved={async () => {
              await reload();
            }}
          />
        </div>

        {draft ? (
          <div className="flex min-w-0 flex-col gap-5">
            <Card className="pb-5">
              <CardHeader
                title={saved ? saved.name : "Bảng giá mới"}
                description="Ô để trống là không giới hạn"
                actions={
                  <>
                    <Button variant="ghost" disabled={busy} onClick={() => void remove()}>
                      {saved ? "Xóa" : "Bỏ"}
                    </Button>
                    <Button
                      variant="primary"
                      loading={busy}
                      disabled={!dirty || !draft.name.trim()}
                      onClick={() => void save()}
                      data-testid="luu-bang"
                    >
                      {changedCells.length ? `Lưu · ${changedCells.length} giá đã sửa` : "Lưu"}
                    </Button>
                  </>
                }
              />
              <ScopeForm
                draft={draft}
                set={(v) => setDraft({ ...draft, ...v })}
                areas={areas}
                groups={data.groups}
                channels={channels}
              />
              <div className="mt-4 flex flex-col gap-2 px-5">
                {overlaps.length ? (
                  <Notice>
                    Có lúc cùng khớp với {overlaps.map((l) => `"${l.name}"`).join(", ")}. Khi đó hệ
                    thống tính giá niêm yết và nhắc thu ngân chọn bảng áp cho đơn.
                  </Notice>
                ) : null}
                {hasApp ? (
                  <Notice tone="blue">
                    Bảng của kênh app tự áp khi thu ngân nhập đơn ở nút “Đơn từ app”. Đơn tại bàn,
                    mang về muốn dùng bảng này thì cần quản lý duyệt.
                  </Notice>
                ) : null}
              </div>
            </Card>
            <PriceTable
              key={draft.id}
              listId={draft.id}
              listName={draft.name || "Bảng giá mới"}
              data={data}
              cells={cells}
              setCells={setCells}
              commissionBp={onlyApp ? draftChannels[0].commissionBp : 0}
            />
          </div>
        ) : (
          <Card>
            <Empty title="Chọn một bảng giá để xem">
              Hoặc bấm “+ Thêm bảng giá”, ví dụ: Giờ vàng, Phòng VIP, GrabFood.
            </Empty>
          </Card>
        )}
      </div>
    </div>
  );
}

function ScopeForm({
  draft,
  set,
  groups,
  areas,
  channels,
}: {
  draft: PriceListScope;
  set: (v: Partial<PriceListScope>) => void;
  groups: PriceListPage["groups"];
  areas: PriceListPage["areas"];
  channels: PriceListPage["channels"];
}) {
  return (
    <div className="mt-4 flex flex-col gap-4 px-5">
      <div className="grid items-end gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
        <Field label="Tên bảng giá" required>
          <Input
            value={draft.name}
            maxLength={100}
            placeholder="Ví dụ: Giờ vàng chiều"
            onChange={(e) => set({ name: e.target.value })}
            data-testid="ten-bang-gia"
          />
        </Field>
        <div className="pb-2">
          <Switch checked={draft.active} onChange={(v) => set({ active: v })} text="Đang dùng" />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Hiệu lực từ ngày">
          <DateInput
            value={draft.dateFrom ?? ""}
            onChange={(e) => set({ dateFrom: e.target.value || null })}
          />
        </Field>
        <Field label="Đến hết ngày">
          <DateInput
            value={draft.dateTo ?? ""}
            onChange={(e) => set({ dateTo: e.target.value || null })}
          />
        </Field>
        <Field label="Từ giờ">
          <Input
            type="time"
            value={draft.timeFrom ?? ""}
            onChange={(e) => set({ timeFrom: e.target.value || null })}
          />
        </Field>
        <Field label="Đến giờ" hint="Đúng giờ này là hết áp dụng">
          <Input
            type="time"
            value={draft.timeTo ?? ""}
            onChange={(e) => set({ timeTo: e.target.value || null })}
          />
        </Field>
      </div>
      <Field group label="Ngày trong tuần">
        <MultiChips
          value={draft.weekdays.map(String)}
          onChange={(v) => set({ weekdays: WEEKDAY_ORDER.filter((d) => v.includes(String(d))) })}
          items={WEEKDAY_ORDER.map((d) => ({ value: String(d), label: WEEKDAY_LABEL[d] }))}
        />
      </Field>
      <Field group label="Kênh">
        <MultiChips
          value={draft.channelIds}
          onChange={(v) => set({ channelIds: v })}
          items={channels
            .filter((c) => c.active || draft.channelIds.includes(c.id))
            .map((c) => ({ value: c.id, label: c.name }))}
        />
      </Field>
      <Field
        group
        label="Nhóm khách"
        hint="Để trống để áp dụng cho mọi khách. Giá mới áp dụng khi gọi thêm món."
      >
        <MultiChips
          value={draft.customerGroupIds ?? []}
          onChange={(v) => set({ customerGroupIds: v })}
          items={groups.map((g) => ({ value: g.id, label: g.name }))}
          empty="Chưa tạo nhóm khách"
        />
      </Field>
      <Field
        group
        label="Khu vực bàn"
        hint="Chọn khu thì bảng giá chỉ áp cho đơn ngồi tại bàn của khu đó"
      >
        <MultiChips
          value={draft.areaIds}
          onChange={(v) => set({ areaIds: v })}
          items={areas.map((a) => ({ value: a.id, label: a.name }))}
          empty="Chưa khai báo khu vực"
        />
      </Field>
    </div>
  );
}

function PriceTable({
  listId,
  listName,
  data,
  cells,
  setCells,
  commissionBp,
}: {
  listId: string;
  listName: string;
  data: PriceListPage;
  cells: Cells;
  setCells: React.Dispatch<React.SetStateAction<Cells>>;
  commissionBp: number;
}) {
  const { rows, categories, lists } = data;
  const [q, setQ] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [source, setSource] = useState("listed");
  const [formula, setFormula] = useState<PriceFormula>({
    op: "DOWN",
    type: "PERCENT",
    value: 0,
    step: 1000,
  });
  const others = lists.filter((l) => l.id !== listId);
  const valueOf = (r: PriceRow) =>
    r.targetId in cells ? cells[r.targetId] : (r.prices[listId] ?? null);
  const missing = rows.filter((r) => r.active && valueOf(r) === null).length;
  const inCategory = (id: string) =>
    !categoryId ||
    id === categoryId ||
    categories.find((c) => c.id === id)?.parentId === categoryId;
  const shown = rows.filter(
    (r) =>
      inCategory(r.categoryId) &&
      matchesSearch(`${r.name} ${r.code}`, q) &&
      (!onlyMissing || valueOf(r) === null),
  );

  function fill() {
    const next: Cells = {};
    for (const r of shown) {
      const base =
        source === "listed"
          ? r.listed
          : source === "current"
            ? (valueOf(r) ?? r.listed)
            : (r.prices[source] ?? r.listed);
      next[r.targetId] = applyFormula(base, formula);
    }
    setCells((c) => ({ ...c, ...next }));
  }

  const change = useCallback(
    (targetId: string, v: number | null) => setCells((c) => ({ ...c, [targetId]: v })),
    [setCells],
  );

  return (
    <Card className="pb-2">
      <CardHeader
        title="Giá theo bảng"
        description={
          missing
            ? `${missing} món, cỡ món chưa có giá riêng, bán theo giá niêm yết`
            : "Mọi món đều có giá riêng"
        }
      />
      <div className="mx-5 mt-4 flex flex-wrap items-end gap-3 rounded-[14px] bg-sunk/70 p-3.5">
        <Field label="Tính từ" className="w-[170px]">
          <Select value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="listed">Giá niêm yết</option>
            <option value="current">Giá đang nhập</option>
            {others.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Cách tính" className="w-[170px]">
          <Select
            value={`${formula.op}-${formula.type}`}
            onChange={(e) => {
              const [op, type] = e.target.value.split("-");
              setFormula({
                ...formula,
                op: op as PriceFormula["op"],
                type: type as PriceFormula["type"],
                value: type === formula.type ? formula.value : 0,
              });
            }}
          >
            <option value="DOWN-PERCENT">Giảm theo %</option>
            <option value="UP-PERCENT">Tăng theo %</option>
            <option value="DOWN-AMOUNT">Giảm số tiền</option>
            <option value="UP-AMOUNT">Tăng số tiền</option>
          </Select>
        </Field>
        <Field label="Mức" className="w-[130px]">
          {formula.type === "PERCENT" ? (
            <PercentInput
              value={formula.value}
              onChange={(v) => setFormula({ ...formula, value: v })}
              data-testid="cong-thuc-muc"
            />
          ) : (
            <MoneyInput
              value={formula.value || null}
              onChange={(v) => setFormula({ ...formula, value: v ?? 0 })}
              data-testid="cong-thuc-muc"
            />
          )}
        </Field>
        <Field label="Làm tròn" className="w-[150px]">
          <Select
            value={formula.step}
            onChange={(e) => setFormula({ ...formula, step: Number(e.target.value) })}
          >
            {FORMULA_STEPS.map((s) => (
              <option key={s} value={s}>
                {s ? `Tới ${formatMoney(s)}đ` : "Không làm tròn"}
              </option>
            ))}
          </Select>
        </Field>
        <Button variant="soft" disabled={!shown.length} onClick={fill} data-testid="ap-cong-thuc">
          Điền {shown.length} giá
        </Button>
        <Button
          variant="ghost"
          disabled={!shown.some((r) => valueOf(r) !== null)}
          onClick={() =>
            setCells((c) => ({
              ...c,
              ...Object.fromEntries(shown.map((r) => [r.targetId, null])),
            }))
          }
        >
          Bỏ giá riêng
        </Button>
        <p className="basis-full text-[13px] text-subtle">
          Công thức điền cho {shown.length} món, cỡ món đang hiện trong bảng dưới. Sửa lại từng ô
          được, bấm Lưu mới áp dụng. Giá niêm yết đổi sau này thì giá riêng không tự đổi theo.
        </p>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3 px-5">
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Tìm món, mã món"
          className="w-[220px]"
          aria-label="Tìm món"
        />
        <div className="w-[200px]">
          <Select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            aria-label="Nhóm món"
          >
            <option value="">Mọi nhóm món</option>
            {categories
              .filter((c) => !c.parentId)
              .flatMap((c) => [c, ...categories.filter((x) => x.parentId === c.id)])
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.parentId ? `– ${c.name}` : c.name}
                </option>
              ))}
          </Select>
        </div>
        <Checkbox
          checked={onlyMissing}
          onChange={setOnlyMissing}
          label="Chỉ món chưa có giá riêng"
        />
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line-soft text-left text-xs text-subtle">
              <th className="min-w-[200px] py-2 pr-3 pl-5 font-semibold">Món</th>
              <th className="px-3 py-2 text-right font-semibold whitespace-nowrap">Giá niêm yết</th>
              <th className="w-[180px] min-w-[170px] px-3 py-2 text-right font-semibold text-brand-700">
                {listName}
              </th>
              {others.map((l) => (
                <th
                  key={l.id}
                  className="px-3 py-2 text-right font-semibold whitespace-nowrap last:pr-5"
                >
                  {l.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <Row
                key={r.targetId}
                row={r}
                value={valueOf(r)}
                edited={r.targetId in cells && cells[r.targetId] !== (r.prices[listId] ?? null)}
                others={others}
                commissionBp={commissionBp}
                onChange={change}
              />
            ))}
          </tbody>
        </table>
        {shown.length === 0 ? <Empty title="Không có món nào" /> : null}
      </div>
    </Card>
  );
}

const Row = memo(function Row({
  row: r,
  value,
  edited,
  others,
  commissionBp,
  onChange,
}: {
  row: PriceRow;
  value: number | null;
  edited: boolean;
  others: PriceListPage["lists"];
  commissionBp: number;
  onChange: (targetId: string, v: number | null) => void;
}) {
  const price = value ?? r.listed;
  return (
    <tr className="border-b border-line-soft last:border-0">
      <td className="py-2 pr-3 pl-5">
        <span className="font-semibold">{r.name}</span>
        {!r.active ? <Badge className="ml-1.5">Ngừng bán</Badge> : null}
        <span className="block text-xs text-subtle">{r.code}</span>
      </td>
      <td className="num px-3 py-2 text-right">{formatMoney(r.listed)}</td>
      <td className="px-3 py-2">
        <MoneyInput
          aria-label={`Giá riêng ${r.name}`}
          className={cn("h-10", edited && "border-gold-500 bg-gold-50")}
          placeholder={formatMoney(r.listed)}
          value={value}
          onChange={(v) => onChange(r.targetId, v)}
        />
        {commissionBp ? (
          <span className="num mt-0.5 block text-right text-xs text-subtle">
            Sau chiết khấu {formatMoney(price - mulRatio(price, commissionBp, 10000))}
          </span>
        ) : null}
      </td>
      {others.map((l) => (
        <td key={l.id} className="num px-3 py-2 text-right text-ink-2 last:pr-5">
          {r.prices[l.id] === undefined ? (
            <span className="text-faint">–</span>
          ) : (
            formatMoney(r.prices[l.id])
          )}
        </td>
      ))}
    </tr>
  );
});
