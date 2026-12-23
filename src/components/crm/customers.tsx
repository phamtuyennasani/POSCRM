"use client";
import { tabClass } from "@/components/ui/tabs";
import { DateInput } from "@/components/admin/date-input";
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { errorMessage } from "@/lib/client/api";
import {
  placeLabel,
  useBranchDownload,
  useBranchLink,
  useBranchScope,
} from "@/lib/client/branch-scope";
import { BranchIn, BranchName, BranchPick } from "@/components/admin/branch-scope";
import { toast } from "@/components/ui/toast";
import { UserRound, Building2, Tags, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Card, CardHeader, Stat, Empty } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Switch } from "@/components/ui/field";
import { MultiChips } from "@/components/ui/chips";
import { matchesSearch } from "@/lib/text";
import { formatMoney as fmt, formatDate, formatDayKey } from "@/lib/format";
import { businessDay } from "@/lib/business-day";
import type { Profile, detail } from "@/modules/crm/profiles";
import {
  Grid,
  Chip,
  Tag,
  Num,
  Meter,
  ExcelImport,
  Find,
  useSave,
  root,
  type Dashboard,
} from "./common";

type Groups = Dashboard["groups"];
function Edit({
  c,
  close,
  groups,
  allowDebt,
  branchName,
}: {
  branchName: string;
  c?: Profile;
  close: () => void;
  groups: Groups;
  allowDebt: boolean;
}) {
  const [form, set] = useState({
    name: c?.name ?? "",
    phone: c?.phone ?? "",
    note: c?.note ?? "",
    gender: c?.gender ?? "",
    birthday: c?.birthday ?? "",
    email: c?.email ?? "",
    address: c?.address ?? "",
    company: c?.company ?? "",
    taxCode: c?.taxCode ?? "",
    groupIds: c?.manualGroups ?? [],
    debtLimit: c?.debtLimit ?? 0,
  });
  const { save, busy } = useSave();
  const labels = {
    name: "Tên khách",
    phone: "Số điện thoại",
    birthday: "Ngày sinh",
    gender: "Giới tính",
    email: "Email",
    address: "Địa chỉ",
    company: "Công ty xuất hóa đơn",
    taxCode: "Mã số thuế",
    note: "Ghi chú cho thu ngân",
  };
  function input(k: keyof typeof labels) {
    if (k === "birthday")
      return (
        <Field label={labels.birthday}>
          <DateInput value={form.birthday} onChange={(birthday) => set({ ...form, birthday })} />
        </Field>
      );
    return (
      <Field
        label={labels[k]}
        required={k === "name" || k === "phone"}
        className={k === "note" && !allowDebt ? "sm:col-span-2" : undefined}
      >
        <Input
          data-autofocus={k === "name" ? true : undefined}
          value={form[k]}
          type={k === "email" ? "email" : k === "phone" ? "tel" : "text"}
          onChange={(e) => set({ ...form, [k]: e.target.value })}
        />
      </Field>
    );
  }
  return (
    <Dialog
      open
      onClose={close}
      dismissable={!busy}
      title={c ? "Sửa hồ sơ" : "Thêm khách"}
      description={placeLabel(branchName)}
      size="lg"
      footer={
        <>
          <Button disabled={busy} onClick={close}>
            Hủy
          </Button>
          <Button
            variant="primary"
            loading={busy}
            onClick={async () => {
              if (await save({ action: "customer", id: c?.id, data: form })) close();
            }}
          >
            Lưu khách
          </Button>
        </>
      }
    >
      <section className="admin-form-section">
        <h3>
          <UserRound size={18} aria-hidden />
          Thông tin liên hệ
        </h3>
        <div className="admin-form-grid">
          {input("name")}
          {input("phone")}
          {input("birthday")}
          {input("gender")}
          {input("email")}
          {input("address")}
        </div>
      </section>
      <section className="admin-form-section">
        <h3>
          <Building2 size={18} aria-hidden />
          Xuất hóa đơn
        </h3>
        <div className="admin-form-grid">
          {input("company")}
          {input("taxCode")}
        </div>
      </section>
      <section className="admin-form-section">
        <h3>
          <Tags size={18} aria-hidden />
          Chăm sóc khách hàng
        </h3>
        <div className="admin-form-grid">
          {input("note")}
          {allowDebt && (
            <Num
              label="Hạn mức nợ (đ)"
              value={form.debtLimit}
              set={(v) => set({ ...form, debtLimit: v })}
            />
          )}
          <Field label="Nhóm tự tạo" group className="sm:col-span-2">
            <MultiChips
              items={groups
                .filter((g) => !g.conditions)
                .map((g) => ({ value: g.id, label: g.name }))}
              value={form.groupIds}
              onChange={(v) => set({ ...form, groupIds: v })}
              empty="Chưa có nhóm tự tạo"
            />
          </Field>
        </div>
      </section>{" "}
    </Dialog>
  );
}
const none = { birthday: 0, spend: 0, days: 0, points: 0, debt: false };
function Conditions({
  value,
  set,
  showDebt,
}: {
  value: typeof none;
  set: (v: typeof none) => void;
  showDebt: boolean;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Field label="Sinh nhật">
        <Select
          value={value.birthday}
          onChange={(e) => set({ ...value, birthday: +e.target.value })}
        >
          <option value={0}>Mọi tháng</option>
          {Array.from({ length: 12 }, (_, i) => (
            <option key={i} value={i + 1}>
              Tháng {i + 1}
            </option>
          ))}
        </Select>
      </Field>
      <Num label="Đã chi từ (đ)" value={value.spend} set={(v) => set({ ...value, spend: v })} />
      <Num label="Số ngày chưa đến từ" value={value.days} set={(v) => set({ ...value, days: v })} />
      <Num label="Điểm từ" value={value.points} set={(v) => set({ ...value, points: v })} />
      {showDebt && (
        <Switch text="Đang nợ" checked={value.debt} onChange={(v) => set({ ...value, debt: v })} />
      )}
    </div>
  );
}
function Group({ close, allowDebt }: { close: () => void; allowDebt: boolean }) {
  const [name, set] = useState(""),
    [auto, toggle] = useState(false),
    [filter, change] = useState(none);
  const { busy, save } = useSave();
  const { place } = useBranchScope();
  return (
    <Dialog
      open
      title="Tạo nhóm khách"
      description={place}
      onClose={close}
      size="lg"
      dismissable={!busy}
      footer={
        <>
          <Button disabled={busy} onClick={close}>
            Hủy
          </Button>
          <Button
            variant="primary"
            loading={busy}
            onClick={async () => {
              if (await save({ action: "group", data: { name, conditions: auto ? filter : null } }))
                close();
            }}
          >
            Tạo nhóm
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label="Tên nhóm">
          <Input data-autofocus value={name} onChange={(e) => set(e.target.value)} />
        </Field>
        <Switch text="Tự động theo điều kiện" checked={auto} onChange={toggle} />
        {auto ? (
          <Conditions value={filter} set={change} showDebt={allowDebt} />
        ) : (
          <p className="text-sm text-muted">Chọn nhóm này khi thêm hoặc sửa hồ sơ khách.</p>
        )}
      </div>
    </Dialog>
  );
}
export function Customers({ data }: { data: Dashboard }) {
  const { all, options, nameOf } = useBranchScope();
  const downloadFile = useBranchDownload();
  const link = useBranchLink();
  // Xem gộp nhiều nơi thì bảng có cột chi nhánh, nhóm khách ghi kèm tên chi nhánh
  const wide = all && options.length > 1;
  const [exporting, setExporting] = useState(false);
  // Chi nhánh nhận khách mới, nhóm mới: nơi đang lọc, hoặc nơi vừa chọn khi đang xem tất cả
  const [target, setTarget] = useState("");
  async function exportExcel() {
    setExporting(true);
    try {
      await downloadFile(root + "/excel", "khach-hang.xlsx");
    } catch (e) {
      toast.error("Chưa xuất được", errorMessage(e));
    } finally {
      setExporting(false);
    }
  }
  const { stats, groups, day, wallet } = data;
  // Gộp nhiều nơi: khách vừa cập nhật lên đầu như khi xem một chi nhánh, không xếp hết nơi này mới tới nơi kia
  const customers = useMemo(
    () =>
      wide
        ? [...data.customers].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        : data.customers,
    [data.customers, wide],
  );
  // Số dư cũ vẫn cần cho đối soát, ngay cả khi quán đã ngừng nhận giao dịch mới.
  const showDebt = wallet.debt || stats.debt !== 0;
  const showPrepaid = wallet.prepaid || stats.issued !== 0 || stats.spent !== 0;
  const [mode, set] = useState(""),
    [q, search] = useState(""),
    [group, pick] = useState(""),
    [f, filter] = useState(none),
    [more, expand] = useState(false),
    [limit, setLimit] = useState(25);
  const month = +day.slice(5, 7);
  // Xem gộp thì nhóm trùng tên ở các chi nhánh là một dòng
  const shownGroups = wide
    ? [...new Map(groups.map((g) => [g.name.trim().toLowerCase(), g])).values()]
    : groups;
  const inGroup = (id: string, c: { groupIds: string[] }) => {
    if (!wide) return c.groupIds.includes(id);
    const name = groups
      .find((g) => g.id === id)
      ?.name.trim()
      .toLowerCase();
    return groups.some((g) => g.name.trim().toLowerCase() === name && c.groupIds.includes(g.id));
  };
  const list = customers.filter(
    (c) =>
      (!q || matchesSearch(c.name + " " + c.phone, q)) &&
      (!group || inGroup(group, c)) &&
      (!f.birthday || Number(c.birthday?.slice(5, 7)) === f.birthday) &&
      (!f.days || (c.days ?? 0) >= f.days) &&
      (!f.debt || c.debt > 0) &&
      c.spend >= f.spend &&
      (!f.points || c.points >= f.points),
  );
  const count = customers.length;
  return (
    <div className="grid min-w-0 gap-[18px]">
      <PageHeader
        crumbs={["Khách hàng", "Danh sách"]}
        title="Khách hàng"
        description={
          fmt(count) +
          (wide ? " khách của " + options.length + " chi nhánh" : " khách") +
          " · thu ngân thấy hạng, điểm, ghi chú khi gắn khách vào đơn"
        }
        actions={
          <>
            <ExcelImport />
            <Button loading={exporting} onClick={exportExcel}>
              Xuất Excel
            </Button>
            <BranchPick
              variant="primary"
              onPick={(branch) => {
                setTarget(branch);
                set("new");
              }}
            >
              + Thêm khách
            </BranchPick>
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat label="Tổng khách" value={fmt(count)} />
        <Stat label="Khách mới tháng này" value={stats.newCount} />
        <Stat label="Tỷ lệ quay lại" value={stats.repeat + "%"} hint="30 ngày gần nhất" />
        <Stat label="Sinh nhật 7 ngày tới" value={stats.birthday} />
      </div>
      <Card className="admin-list-panel">
        <div className="admin-filters">
          <Find q={q} set={search} hint="Tên, số điện thoại" />
          <Chip
            active={!group && !Object.values(f).some(Boolean)}
            onClick={() => {
              filter(none);
              pick("");
              search("");
            }}
          >
            Tất cả
          </Chip>
          <Chip
            active={f.birthday === month}
            onClick={() => filter({ ...f, birthday: f.birthday === month ? 0 : month })}
          >
            Sinh nhật tháng này
          </Chip>
          <Chip
            active={f.days === 60}
            onClick={() => filter({ ...f, days: f.days === 60 ? 0 : 60 })}
          >
            Vắng 60 ngày
          </Chip>
          {showDebt && (
            <Chip active={f.debt} onClick={() => filter({ ...f, debt: !f.debt })}>
              Đang nợ
            </Chip>
          )}
          <Select
            className="h-10 w-36"
            aria-label="Nhóm khách"
            value={group}
            onChange={(e) => pick(e.target.value)}
          >
            <option value="">Mọi nhóm</option>
            {shownGroups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </Select>
          <Button aria-expanded={more} onClick={() => expand(!more)}>
            <SlidersHorizontal size={16} aria-hidden />
            Lọc thêm
          </Button>
        </div>
        {more && (
          <div className="border-t border-line bg-soft px-4 py-4 sm:px-5">
            <Conditions value={f} set={filter} showDebt={showDebt} />
          </div>
        )}
        <Grid
          numeric={(showDebt ? [3, 4, 6] : [3, 4]).map((i) => i + Number(wide))}
          labels={[
            "Khách",
            "Điện thoại",
            ...(wide ? ["Chi nhánh"] : []),
            "Hạng",
            "Điểm",
            "Tổng chi (đ)",
            "Lần cuối",
            ...(showDebt ? ["Công nợ"] : []),
            "Nhóm",
          ]}
        >
          {list.slice(0, limit).map((c) => (
            <tr key={c.id}>
              <td>
                <Link className="row-name" href={link("/quan-ly/khach-hang/" + c.id)}>
                  {c.name}
                </Link>
              </td>
              <td>{c.phone}</td>
              {wide && (
                <td>
                  <BranchName id={c.branchId} />
                </td>
              )}
              <td>
                <Tag dark={!!c.tier}>{c.tier?.name ?? "Thành viên"}</Tag>
              </td>
              <td>{fmt(c.points)}</td>
              <td>{fmt(c.spend)}</td>
              <td>{c.days === 0 ? "Hôm nay" : c.last ? formatDayKey(c.last) : "—"}</td>
              {showDebt && <td>{c.debt ? fmt(c.debt) : "—"}</td>}
              <td className="text-muted">
                {groups
                  .filter((g) => c.groupIds.includes(g.id))
                  .map((g) => g.name)
                  .join(", ") || "—"}
              </td>
            </tr>
          ))}
        </Grid>
        {!list.length && (
          <Empty title={count ? "Không có khách khớp bộ lọc" : "Chưa có khách hàng"}>
            Thêm khách hoặc dùng tệp mẫu từ Xuất Excel để nhập danh sách.
          </Empty>
        )}
        {list.length > limit && (
          <div className="flex justify-center border-t border-line p-3">
            <Button onClick={() => setLimit(limit + 25)}>
              Xem thêm · {limit}/{list.length}
            </Button>
          </div>
        )}
      </Card>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader
            title="Nhóm khách"
            actions={
              <BranchPick
                onPick={(branch) => {
                  setTarget(branch);
                  set("group");
                }}
              >
                + Nhóm
              </BranchPick>
            }
          />
          <div className="p-4">
            <Grid numeric={[2]} labels={["Nhóm", "Loại", "Số khách"]}>
              {shownGroups.map((g) => (
                <tr key={g.id}>
                  <td>
                    <button
                      className="text-brand-700"
                      onClick={() => {
                        filter(none);
                        pick(g.id);
                      }}
                    >
                      {g.name}
                    </button>
                  </td>
                  <td>{g.conditions ? "Tự động theo điều kiện" : "Tự tạo"}</td>
                  <td>{customers.filter((c) => inGroup(g.id, c)).length}</td>
                </tr>
              ))}
            </Grid>
            {!groups.length && (
              <p className="p-3 text-sm text-muted">
                Tạo nhóm thủ công hoặc theo mức chi, điểm và lần đến gần nhất.
              </p>
            )}
          </div>
        </Card>
        <Card className="p-5">
          <h2 className="mb-2 text-[17px] font-bold">Báo cáo khách</h2>
          <Meter
            name="Quay lại trong 30 ngày"
            value={stats.repeat + "%"}
            ratio={stats.repeat / 100}
          />
          <Meter
            name="Chi tiêu trung bình"
            value={fmt(stats.average) + "đ"}
            ratio={stats.average / Math.max(1, ...customers.map((c) => c.spend))}
          />
          <Meter
            name="Lâu chưa đến 60 ngày"
            value={stats.absent + " khách"}
            ratio={stats.absent / (count || 1)}
          />
          <div className="mt-3 grid grid-cols-2 gap-3 border-t border-line pt-4 text-sm">
            {[
              ["Tổng chi sau hoàn", stats.sales],
              ...(showDebt ? [["Công nợ", stats.debt]] : []),
              ["Điểm hiện có", stats.points],
              ["Tiền cọc giữ lại", stats.kept],
              ...(showPrepaid
                ? [
                    ["Bán và nạp thẻ", stats.issued],
                    ["Đã dùng thẻ", stats.spent],
                  ]
                : []),
            ].map(([label, v]) => (
              <p key={label} className="text-muted">
                {label}
                <b className="block text-ink">{fmt(Number(v))}</b>
              </p>
            ))}
          </div>
          {showPrepaid && (
            <p className="mt-3 text-xs text-muted">
              Tiền bán và nạp thẻ là khoản nhận trước. Doanh thu bán hàng ghi nhận khi đơn hoàn tất.
            </p>
          )}
        </Card>
      </div>
      {mode && (
        <BranchIn branch={target}>
          {mode === "new" ? (
            <Edit
              close={() => set("")}
              groups={groups.filter((g) => g.branchId === target)}
              allowDebt={wallet.debt}
              branchName={nameOf(target)}
            />
          ) : (
            <Group close={() => set("")} allowDebt={wallet.debt} />
          )}
        </BranchIn>
      )}
    </div>
  );
}

export function CustomerDetail({
  data,
  groups,
  value,
  branchName,
}: {
  branchName: string;
  data: Awaited<ReturnType<typeof detail>>;
  groups: Groups;
  value: number;
}) {
  const { customer: c, history, points, debts, cards, prepaid, favorites, wallet } = data;
  const showDebt = wallet.debt || debts.length > 0 || c.debt !== 0;
  const showPrepaid = wallet.prepaid || cards.length > 0 || prepaid.length > 0 || c.prepaid !== 0;
  const [mode, set] = useState(""),
    [tab, pick] = useState(0),
    [amount, change] = useState(0),
    [reason, describe] = useState("");
  const { busy, save } = useSave();
  // Quay lại danh sách thì giữ chi nhánh đang lọc lúc mở hồ sơ
  const cn = useSearchParams().get("cn");
  const ledger = tab === 1 ? points : tab === 2 ? debts : prepaid;
  const close = () => {
    set("");
    change(0);
    describe("");
  };
  return (
    <div className="grid gap-[18px]">
      <PageHeader
        crumbs={["Khách hàng", "Danh sách", c.name]}
        title={c.name}
        description={
          <>
            <Link
              className="text-brand-700"
              href={"/quan-ly/khach-hang" + (cn ? "?cn=" + encodeURIComponent(cn) : "")}
            >
              Danh sách khách
            </Link>{" "}
            · {c.visits} lần đến · lần cuối {c.last ? formatDayKey(c.last) : "chưa mua"} · tạo tại{" "}
            {branchName} ngày {formatDate(c.createdAt)}
          </>
        }
        actions={
          <>
            {c.tier && (
              <Tag dark>
                {c.tier.name} · giảm {c.tier.discountBp / 100}%
              </Tag>
            )}
            <Button onClick={() => set("edit")}>Sửa</Button>
            <Button onClick={() => set("POINTS")}>Điều chỉnh điểm</Button>
          </>
        }
      />
      <div
        className={
          "grid grid-cols-2 gap-3 " +
          (showDebt && showPrepaid
            ? "xl:grid-cols-4"
            : showDebt || showPrepaid
              ? "xl:grid-cols-3"
              : "")
        }
      >
        <div className="rounded-card bg-brand-950 px-5 py-4 text-[13px] text-white">
          Tổng chi<b className="my-1 block text-2xl">{fmt(c.spend)}đ</b>
          {c.visits} hóa đơn
        </div>
        <Stat
          label="Điểm hiện có"
          value={fmt(c.points)}
          hint={
            c.pointsToRecover
              ? "Chờ thu hồi " + fmt(c.pointsToRecover) + " điểm từ lần tích sau"
              : "= " + fmt(c.points * value) + "đ khi dùng"
          }
        />
        {showDebt && (
          <Stat
            label="Công nợ"
            value={fmt(c.debt) + "đ"}
            hint={wallet.debt ? "Hạn mức " + fmt(c.debtLimit) + "đ" : "Chỉ xem lịch sử"}
          />
        )}
        {showPrepaid && (
          <Stat
            label="Thẻ trả trước"
            value={fmt(c.prepaid) + "đ"}
            hint={wallet.prepaid ? undefined : "Chỉ xem lịch sử"}
          />
        )}
      </div>
      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.9fr)_minmax(280px,1fr)]">
        <div className="min-w-0">
          <div className="mb-4 flex gap-1 overflow-x-auto border-b border-line [scrollbar-width:none]">
            {["Lịch sử ăn uống", "Điểm", showDebt && "Công nợ", showPrepaid && "Thẻ trả trước"].map(
              (name, i) =>
                name && (
                  <button
                    key={i}
                    onClick={() => pick(i)}
                    aria-pressed={i === tab}
                    className={tabClass(i === tab)}
                  >
                    {name}
                  </button>
                ),
            )}
          </div>
          <Card className="p-4">
            {tab === 2 && wallet.debt && <Button onClick={() => set("DEBT")}>Điều chỉnh nợ</Button>}
            {c.walletId && (tab === 1 || tab === 3) && (
              <p className="mb-2 text-sm text-subtle">
                Số dư dùng chung. Lịch sử bên dưới chỉ gồm giao dịch tại chi nhánh này.
              </p>
            )}
            {tab === 3 &&
              cards.map((card) => (
                <p className="py-2 font-semibold" key={card.id}>
                  {card.code} · {fmt(card.balance)}đ
                </p>
              ))}
            {tab === 0 ? (
              <Grid
                numeric={[4, 5]}
                labels={["Ngày", "Hóa đơn", "Bàn", "Món chính", "Tổng", "Điểm"]}
              >
                {history.map((o) => (
                  <tr key={o.id}>
                    <td>{formatDayKey(o.day)}</td>
                    <td>{o.code}</td>
                    <td>{o.tables || "—"}</td>
                    <td>{o.items}</td>
                    <td>{fmt(o.total)}</td>
                    <td>{fmt(o.points)}</td>
                  </tr>
                ))}
              </Grid>
            ) : (
              <Grid numeric={[2]} labels={["Ngày", "Diễn giải", "Biến động"]}>
                {ledger.map((l) => (
                  <tr key={l.id}>
                    <td>{formatDayKey(businessDay(new Date(l.createdAt), "00:00"))}</td>
                    <td>{l.reason}</td>
                    <td>{fmt(l.amount)}</td>
                  </tr>
                ))}
              </Grid>
            )}
            {!(tab ? ledger : history).length && <Empty title="Chưa có giao dịch" />}
          </Card>
        </div>
        <div className="grid content-start gap-4">
          <Card className="grid gap-2 p-5 text-sm">
            <h2 className="mb-1 text-[17px] font-bold">Thông tin</h2>
            {[
              ["Điện thoại", c.phone],
              ["Sinh nhật", c.birthday ? formatDayKey(c.birthday) : null],
              ["Email", c.email],
              ["Địa chỉ", c.address],
              [
                "Nhóm",
                groups
                  .filter((g) => c.groupIds.includes(g.id))
                  .map((g) => g.name)
                  .join(", "),
              ],
              ["Xuất hóa đơn", [c.company, c.taxCode].filter(Boolean).join(" · ")],
              ["Ưu đãi", c.tier?.benefit],
            ].map(([k, v]) => (
              <p
                className="grid grid-cols-[minmax(0,1fr)] gap-0.5 wrap-anywhere min-[380px]:grid-cols-[100px_minmax(0,1fr)] min-[380px]:gap-2"
                key={k}
              >
                <span className="text-muted">{k}</span>
                <span className="min-w-0">{v || "—"}</span>
              </p>
            ))}
            <b className="mt-3">Ghi chú cho thu ngân</b>
            <p className="rounded-xl border border-line p-3">{c.note || "Chưa có ghi chú"}</p>
          </Card>
          <Card className="p-5">
            <h2 className="mb-2 font-bold">Món hay gọi</h2>
            {favorites.map(([name, n]) => (
              <Meter key={name} name={name} value={n + " lần"} ratio={n / favorites[0][1]} />
            ))}
            {!favorites.length && <p className="text-sm text-muted">Chưa có lịch sử gọi món</p>}
          </Card>
        </div>
      </div>
      {mode === "edit" && (
        <Edit c={c} groups={groups} allowDebt={wallet.debt} close={close} branchName={branchName} />
      )}
      {(mode === "POINTS" || (mode === "DEBT" && wallet.debt)) && (
        <Dialog
          open
          onClose={close}
          title={mode === "DEBT" ? "Điều chỉnh nợ" : "Điều chỉnh điểm"}
          footer={
            <Button
              variant="primary"
              disabled={!reason.trim() || !amount}
              loading={busy}
              onClick={async () => {
                if (
                  await save({ kind: mode, customerId: c.id, amount, reason }, root + "?op=adjust")
                )
                  close();
              }}
            >
              Xác nhận điều chỉnh
            </Button>
          }
        >
          <div className="grid gap-3">
            <Num label="Biến động (số âm để trừ)" min={-2000000000} value={amount} set={change} />
            <Field label="Lý do" required>
              <Input value={reason} onChange={(e) => describe(e.target.value)} />
            </Field>
          </div>
        </Dialog>
      )}
    </div>
  );
}
