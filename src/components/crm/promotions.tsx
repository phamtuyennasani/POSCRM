"use client";
import { useState } from "react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, Empty, Stat } from "@/components/ui/card";
import { Field, Input, Select, Textarea, Switch } from "@/components/ui/field";
import { DateInput } from "@/components/admin/date-input";
import { TimeInput } from "@/components/ui/time-input";
import { Dialog } from "@/components/ui/dialog";
import { formatMoney as fmt, formatDayKey } from "@/lib/format";
import { matchesSearch } from "@/lib/text";
import { placeLabel, useBranchScope, useUnsaved } from "@/lib/client/branch-scope";
import { BranchIn, BranchName, BranchPick } from "@/components/admin/branch-scope";
import { forms, ruleSchema, type Rule } from "@/modules/crm/discounts";
import {
  Grid,
  Chip,
  Find,
  Tag,
  Num,
  Pick,
  ExcelImport,
  useSave,
  useSaveAt,
  root,
  type Programs,
} from "./common";
type Program = Programs["programs"][number];
const url = root + "?op=program";
const blank = {
  name: "",
  coded: false,
  perCustomer: 0,
  stack: false,
  budget: 0,
  rule: ruleSchema.parse({ kind: "ORDER", value: 10 }),
};
const fresh = { pattern: "KM-XXXXXX", count: 0, manual: "" };
const codesOf = (v: typeof fresh) => ({ ...v, manual: v.manual.split(/[\s,;]+/).filter(Boolean) });
const labels: Record<Rule["kind"], string> = {
  ORDER: "Theo % hoặc số tiền trên cả đơn",
  VALUE: "Đơn từ mức chi đã đặt",
  BUY: "Mua món A, giảm hoặc tặng món B",
  FIXED: "Một nhóm món cùng giá",
};
function Codes({ v, set }: { v: typeof fresh; set: (x: typeof fresh) => void }) {
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <Field label="Cú pháp mã" hint="Mỗi X là một ký tự ngẫu nhiên">
        <Input
          value={v.pattern}
          onChange={(e) => set({ ...v, pattern: e.target.value.toUpperCase() })}
        />
      </Field>
      <Num label="Số mã tự tạo" max={5000} value={v.count} set={(count) => set({ ...v, count })} />
      <Field label="Mã nhập tay" hint="Mỗi dòng một mã, mỗi mã dùng một lần">
        <Textarea
          rows={2}
          value={v.manual}
          onChange={(e) => set({ ...v, manual: e.target.value })}
        />
      </Field>
    </div>
  );
}
function Targets({
  label,
  options,
  ids,
  set,
}: {
  label: string;
  options: { name: string; id: string }[];
  ids: string[];
  set: (v: string[]) => void;
}) {
  return (
    <div>
      <Pick
        label={label}
        items={options.filter((i) => !ids.includes(i.id))}
        empty="Chọn thêm"
        value=""
        set={(v) => {
          if (v) set([...ids, v]);
        }}
      />
      <div className="mt-1 flex flex-wrap gap-1">
        {ids.map((id) => (
          <Chip key={id} active onClick={() => set(ids.filter((i) => i !== id))}>
            {options.find((i) => i.id === id)?.name} ×
          </Chip>
        ))}
      </div>
    </div>
  );
}
function Create({
  data,
  original,
  close,
}: {
  data: Programs;
  original?: Program;
  close: () => void;
}) {
  const [form, set] = useState(
      original ? { ...original, name: original.name + " (bản sao)" } : blank,
    ),
    [codes, edit] = useState(fresh);
  const r = form.rule,
    update = (change: Partial<Rule>) => set({ ...form, rule: { ...r, ...change } });
  const { busy, save } = useSave();
  const { place } = useBranchScope();
  useUnsaved(true);
  const submit = async () => {
    const rule = {
      ...r,
      gifts: r.kind === "BUY" || r.kind === "VALUE" ? r.gifts : [],
      threshold: r.kind === "VALUE" ? r.threshold : 0,
    };
    if (
      await save(
        {
          action: "promo",
          data: { ...form, rule },
          codes: form.coded ? codesOf(codes) : undefined,
        },
        url,
        "Đã tạo khuyến mại",
      )
    )
      close();
  };
  return (
    <div className="grid gap-[18px]">
      <PageHeader
        crumbs={["Khách hàng", "Khuyến mại", "Tạo mới"]}
        title="Tạo khuyến mại"
        description={
          (place ? place + ". " : "") + "Ưu đãi được tính theo món trên đơn và lưu cùng hóa đơn."
        }
        actions={
          <>
            <Button onClick={close}>Hủy</Button>
            <Button variant="primary" loading={busy} onClick={submit}>
              Lưu và chạy
            </Button>
          </>
        }
      />
      <Card className="grid gap-4 p-5">
        <h2 className="text-[17px] font-bold">Hình thức</h2>
        <Field label="Tên chương trình">
          <Input value={form.name} onChange={(e) => set({ ...form, name: e.target.value })} />
        </Field>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {(Object.keys(forms) as Rule["kind"][]).map((kind) => (
            <button
              type="button"
              key={kind}
              onClick={() =>
                update({
                  kind,
                  value: kind === "FIXED" ? 19000 : kind === "BUY" ? 100 : 10,
                  mode: "PERCENT",
                })
              }
              className={
                "rounded-xl border p-3 text-left text-sm " +
                (r.kind === kind ? "border-brand-700 bg-brand-50" : "border-line-2")
              }
            >
              <b>{forms[kind]}</b>
              <p className="mt-1 text-[13px] text-muted">{labels[kind]}</p>
            </button>
          ))}
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {r.kind === "BUY" && (
            <Num label="Số phần mua" min={1} value={r.buy} set={(buy) => update({ buy })} />
          )}
          {r.kind === "VALUE" && (
            <Num
              label="Giá trị đơn từ (đ)"
              value={r.threshold}
              set={(threshold) => update({ threshold })}
            />
          )}
          <Targets
            label="Món áp dụng"
            options={data.products}
            ids={r.products}
            set={(products) => update({ products })}
          />
          <Targets
            label="Nhóm món áp dụng"
            options={data.categories}
            ids={r.categories}
            set={(categories) => update({ categories })}
          />
          {(r.kind === "VALUE" || r.kind === "BUY") && (
            <>
              <Targets
                label="Món tặng hoặc giảm"
                options={data.products}
                ids={r.gifts}
                set={(gifts) => update({ gifts })}
              />
              {!!r.gifts.length && (
                <Num
                  label="Số phần ưu đãi"
                  min={1}
                  value={r.give}
                  set={(give) => update({ give })}
                />
              )}
            </>
          )}
          {r.kind !== "FIXED" && (
            <Field label="Kiểu giảm">
              <Select
                value={r.mode}
                onChange={(e) => update({ mode: e.target.value as Rule["mode"] })}
              >
                <option value="PERCENT">Phần trăm</option>
                <option value="AMOUNT">Số tiền</option>
              </Select>
            </Field>
          )}
          <Num
            label={
              r.kind === "FIXED"
                ? "Đồng giá (đ)"
                : r.mode === "PERCENT"
                  ? "Giảm (%) · 100 để tặng"
                  : "Giảm (đ)"
            }
            value={r.value}
            set={(value) => update({ value })}
          />
        </div>
      </Card>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(260px,1fr)]">
        <div className="grid gap-4">
          <Card className="grid gap-4 p-5">
            <h2 className="font-bold">Điều kiện</h2>
            <div className="grid grid-cols-2 gap-3">
              {(["from", "to", "start", "end"] as const).map((k, i) => (
                <Field key={k} label={["Hiệu lực từ", "Đến ngày", "Từ giờ", "Đến giờ"][i]}>
                  {i < 2 ? (
                    <DateInput value={r[k] ?? ""} onChange={(v) => update({ [k]: v || null })} />
                  ) : (
                    <TimeInput value={r[k] ?? ""} onChange={(v) => update({ [k]: v || null })} />
                  )}
                </Field>
              ))}
              <Pick
                label="Nhóm khách"
                items={data.groups}
                value={r.groupId}
                set={(v) => update({ groupId: v || null })}
              />
              <Pick
                label="Hạng thành viên"
                items={data.tiers}
                value={r.tierId}
                set={(v) => update({ tierId: v || null })}
              />
              <Pick
                label="Kênh bán"
                items={[
                  { id: "DINE_IN", name: "Tại quán" },
                  { id: "TAKEAWAY", name: "Mang về" },
                  { id: "DELIVERY", name: "Đơn app" },
                ]}
                value={r.channel}
                set={(v) => update({ channel: (v as Rule["channel"]) || null })}
              />
              <Switch
                text="Chỉ sinh nhật khách"
                checked={r.birthday}
                onChange={(birthday) => update({ birthday })}
              />
            </div>
            <Field group label="Ngày trong tuần" hint="Để trống để áp dụng mọi ngày">
              <div className="flex flex-wrap gap-1">
                {[1, 2, 3, 4, 5, 6, 0].map((i) => (
                  <Chip
                    key={i}
                    active={r.weekdays.includes(i)}
                    onClick={() =>
                      update({
                        weekdays: r.weekdays.includes(i)
                          ? r.weekdays.filter((d) => i !== d)
                          : [...r.weekdays, i],
                      })
                    }
                  >
                    {i ? "T" + (i + 1) : "CN"}
                  </Chip>
                ))}
              </div>
            </Field>
          </Card>
          <Card className="grid gap-3 p-5">
            <h2 className="font-bold">Giới hạn</h2>
            <div className="grid grid-cols-2 gap-3">
              <Num
                label="Ngân sách tối đa (đ)"
                value={form.budget}
                set={(budget) => set({ ...form, budget })}
              />
              <Num
                label="Số lần mỗi khách"
                value={form.perCustomer}
                set={(perCustomer) => set({ ...form, perCustomer })}
              />
            </div>
            <p className="text-xs text-muted">
              Để 0 nếu không giới hạn. Giới hạn mỗi khách tính cho cả chương trình.
            </p>
            <Switch
              text="Gộp với chương trình khác"
              checked={form.stack}
              onChange={(stack) => set({ ...form, stack })}
            />
          </Card>
        </div>
        <Card className="p-5">
          <h2 className="mb-3 font-bold">Xem trước</h2>
          <div className="rounded-xl bg-sunk p-4 text-sm">
            <p className="mb-2 text-muted">{forms[r.kind]}</p>
            <b>{form.name || "Tên chương trình"}</b>
            <p className="mt-2 text-brand-800">
              {r.kind === "FIXED" ? "Đồng giá " : "Giảm "}
              {fmt(r.value)}
              {r.kind === "FIXED" || r.mode === "AMOUNT" ? "đ" : "%"}
            </p>
            {r.gifts.length > 0 && (
              <p>
                Cho {r.give} phần{" "}
                {data.products
                  .filter((p) => r.gifts.includes(p.id))
                  .map((p) => p.name)
                  .join(" hoặc ")}
              </p>
            )}
          </div>
          <p className="mt-3 rounded-xl bg-gold-50 p-3 text-[13px] text-gold-900">
            Khi tách hoặc ghép đơn, phần mềm tính lại ưu đãi. Tiền hoàn căn cứ vào số đã trả cho
            từng món.
          </p>
        </Card>
      </div>
      <Card className="grid gap-4 p-5">
        <Switch
          text="Chỉ áp dụng khi nhập mã khuyến mại"
          checked={form.coded}
          onChange={(coded) => set({ ...form, coded })}
        />
        {form.coded && <Codes v={codes} set={edit} />}
      </Card>
    </div>
  );
}
export function Promotions({ data }: { data: Programs }) {
  const [q, search] = useState(""),
    [status, filter] = useState(""),
    [mode, set] = useState(""),
    [id, pick] = useState(""),
    [target, setTarget] = useState(""),
    [codes, edit] = useState(fresh);
  const { programs, stats } = data;
  const { all, options, nameOf } = useBranchScope();
  const wide = all && options.length > 1;
  const p = programs.find((x) => x.id === id),
    close = () => {
      set("");
      pick("");
      edit(fresh);
    };
  // Dừng, chạy lại, tạo và khóa mã đều gửi về chi nhánh của chương trình đang mở
  const { busy, save } = useSaveAt(p?.branchId);
  if (mode === "create") {
    // Sao chép thì ở lại chi nhánh của bản gốc; tạo mới thì vào nơi đang lọc hoặc nơi vừa chọn
    const branch = p?.branchId ?? target;
    const mine = <T extends { branchId: string }>(rows: T[]) =>
      rows.filter((x) => x.branchId === branch);
    const form = (
      <Create
        data={{
          ...data,
          products: mine(data.products),
          categories: mine(data.categories),
          groups: mine(data.groups),
          tiers: mine(data.tiers),
        }}
        original={p}
        close={close}
      />
    );
    return wide ? <BranchIn branch={branch}>{form}</BranchIn> : form;
  }
  const rows = programs.filter((x) => matchesSearch(x.name, q) && (!status || x.status === status));
  return (
    <div className="grid min-w-0 gap-[18px]">
      <PageHeader
        crumbs={["Khách hàng", "Khuyến mại"]}
        title="Khuyến mại"
        description="Thu ngân xem, chọn và đổi ưu đãi khi thanh toán"
        actions={
          <>
            <Button
              onClick={() => {
                pick(programs.find((p) => p.coded)?.id ?? "");
                set("codes");
              }}
            >
              Mã khuyến mại
            </Button>
            <BranchPick
              variant="primary"
              ask="Tạo cho chi nhánh nào?"
              onPick={(branch) => {
                setTarget(branch);
                set("create");
              }}
            >
              + Tạo khuyến mại
            </BranchPick>
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat label="Đang chạy" value={programs.filter((x) => x.status === "Đang chạy").length} />
        <Stat label="Lượt dùng tháng này" value={stats.count} />
        <Stat label="Tiền đã giảm tháng này" value={fmt(stats.saved) + "đ"} />
        <Stat
          label="Doanh thu kéo theo"
          value={fmt(stats.revenue) + "đ"}
          hint="Hóa đơn có khuyến mại tháng này"
        />
      </div>
      <Card className="admin-list-panel">
        <div className="admin-filters">
          <Find hint="Tên chương trình" q={q} set={search} />
          {["", "Đang chạy", "Đã kết thúc", "Đã dừng"].map((s) => (
            <Chip key={s} active={status === s} onClick={() => filter(s)}>
              {s || "Tất cả"}
            </Chip>
          ))}
        </div>
        <Grid
          numeric={[4, 5, 6].map((i) => i + Number(wide))}
          labels={[
            "Chương trình",
            ...(wide ? ["Chi nhánh"] : []),
            "Hình thức",
            "Thời gian",
            "Điều kiện",
            "Lượt dùng",
            "Tiền giảm",
            "Doanh thu kéo theo",
            "Trạng thái",
            "",
          ]}
        >
          {rows.map((p) => (
            <tr key={p.id}>
              <td>
                <button
                  className="text-left font-semibold hover:text-brand-700"
                  onClick={() => {
                    pick(p.id);
                    set("detail");
                  }}
                >
                  {p.name}
                </button>
              </td>
              {wide && (
                <td>
                  <BranchName id={p.branchId} />
                </td>
              )}
              <td>{forms[p.rule.kind]}</td>
              <td>
                {p.rule.from || p.rule.to
                  ? [p.rule.from, p.rule.to].join(" - ")
                  : p.rule.start
                    ? p.rule.start + " - " + p.rule.end
                    : "Luôn chạy"}
              </td>
              <td>
                {p.coded
                  ? p.codes.length + " mã"
                  : p.rule.birthday
                    ? "Sinh nhật"
                    : p.rule.threshold
                      ? "Từ " + fmt(p.rule.threshold)
                      : p.rule.groupId
                        ? data.groups.find((g) => g.id === p.rule.groupId)?.name
                        : "Mọi khách"}
              </td>
              <td>{p.invoices.length}</td>
              <td>{fmt(p.saved)}</td>
              <td>{fmt(p.revenue)}</td>
              <td>
                <Tag dark={p.status === "Đang chạy"}>{p.status}</Tag>
              </td>
              <td>
                <button
                  className="font-semibold text-brand-700"
                  onClick={() => {
                    pick(p.id);
                    set("create");
                  }}
                >
                  Sao chép
                </button>
              </td>
            </tr>
          ))}
        </Grid>
        {!rows.length && <Empty title="Chưa có chương trình phù hợp" />}
      </Card>
      {mode === "detail" && p && (
        <Dialog
          open
          title={p.name}
          description={wide ? placeLabel(nameOf(p.branchId)) : undefined}
          size="lg"
          onClose={close}
          footer={
            <>
              <Button onClick={() => save({ action: "toggle", id, active: !p.active }, url)}>
                {p.active ? "Dừng chương trình" : "Chạy lại"}
              </Button>
              {p.coded && <Button onClick={() => set("codes")}>Mã khuyến mại</Button>}
            </>
          }
        >
          <Grid numeric={[2, 3]} labels={["Ngày", "Hóa đơn", "Tiền giảm", "Doanh thu sau hoàn"]}>
            {p.invoices.map((i) => (
              <tr key={i.id}>
                <td>{formatDayKey(i.day)}</td>
                <td>{i.code}</td>
                <td>{fmt(i.amount)}</td>
                <td>{fmt(i.revenue)}</td>
              </tr>
            ))}
          </Grid>
          {!p.invoices.length && <Empty title="Chưa có hóa đơn áp dụng" />}
        </Dialog>
      )}
      {mode === "codes" && (
        <Dialog open size="xl" title="Mã khuyến mại" onClose={close}>
          <div className="grid gap-4">
            <Pick
              label="Chương trình dùng mã"
              items={programs
                .filter((p) => p.coded)
                .map((p) => (wide ? { ...p, name: p.name + " · " + nameOf(p.branchId) } : p))}
              value={id}
              set={pick}
              empty="Chọn chương trình"
            />
            {p?.coded ? (
              <BranchIn branch={p.branchId}>
                <Codes v={codes} set={edit} />
                <div className="flex gap-3">
                  <Button
                    loading={busy}
                    variant="primary"
                    onClick={async () => {
                      if (await save({ action: "codes", id, codes: codesOf(codes) }, url))
                        edit(fresh);
                    }}
                  >
                    Tạo mã
                  </Button>
                  <ExcelImport promotion={p.id} />
                </div>
                <p className="text-sm text-muted">Tệp Excel có tiêu đề ở dòng đầu và mã ở cột A.</p>
                <Grid labels={["Mã", "Trạng thái", "Hóa đơn", ""]}>
                  {p.codes.map((c) => (
                    <tr key={c.id}>
                      <td>{c.code}</td>
                      <td>{c.used ? "Đã dùng" : c.active ? "Chưa dùng" : "Đã khóa"}</td>
                      <td>{c.used}</td>
                      <td>
                        {!c.used && (
                          <Button
                            size="sm"
                            onClick={() =>
                              save({ action: "toggleCode", id: c.id, active: !c.active }, url)
                            }
                          >
                            {c.active ? "Khóa" : "Mở khóa"}
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </Grid>
              </BranchIn>
            ) : (
              <Empty title="Chọn hoặc tạo chương trình có sử dụng mã" />
            )}
          </div>
        </Dialog>
      )}
    </div>
  );
}
