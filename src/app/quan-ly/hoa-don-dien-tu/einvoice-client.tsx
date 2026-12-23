"use client";

import { BranchIn, BranchName, BranchSelect } from "@/components/admin/branch-scope";
import { Find } from "@/components/crm/common";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CloudOff } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Empty, Notice, Stat } from "@/components/ui/card";
import { Badge, type Tone } from "@/components/ui/badge";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/field";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { ApprovalCancelled, useApproval } from "@/components/auth/approval";
import { errorMessage } from "@/lib/client/api";
import {
  hasUnsaved,
  useBranchApi,
  useBranchLink,
  useBranchScope,
  useUnsaved,
} from "@/lib/client/branch-scope";
import { useApi } from "@/lib/client/use-api";
import { formatDateTime, formatMoney, formatTime } from "@/lib/format";
import { cn } from "@/lib/cn";
import { P } from "@/modules/auth/permissions";

// Hóa đơn điện tử (2.1.6, 2.1.7, 2.1.9, 2.1.10; KE-HOACH 5.5 "Quy tắc phát hành"). Đang xem tất cả chi nhánh thì
// hóa đơn và số đếm gộp mọi nơi; phát hành lại, sửa, hủy một hóa đơn là làm ở chi nhánh của nó. Bật phát hành,
// nhà cung cấp, hạn gửi là cài đặt của từng chi nhánh.

type StatusFilter = "all" | "waiting" | "failed" | "issued" | "corrected";
type Status = "PENDING" | "SENDING" | "ISSUED" | "FAILED" | "CANCELLED" | "REPLACED" | "ADJUSTED";
type Kind = "REPLACE" | "ADJUST" | "CANCEL";

interface Deadline {
  at: string;
  state: "ok" | "soon" | "overdue";
  text: string;
}

interface Row {
  id: string;
  branchId: string;
  orderCode: string;
  completedAt: string | null;
  buyer: string;
  total: number;
  status: Status;
  statusLabel: string;
  errorKind: string | null;
  error: string | null;
  symbol: string | null;
  number: string | null;
  deadline: Deadline | null;
  correction: { kind: Kind; kindLabel: string; status: Status } | null;
}

interface Outage {
  id: string;
  branchId: string;
  startedAt: string;
  endedAt: string | null;
  failures: number;
  lastError: string | null;
}

interface ListData {
  /** Mỗi chi nhánh đang xem: đã bật phát hành chưa, nhà cung cấp, lần mất kết nối đang diễn ra */
  branches: {
    branchId: string;
    enabled: boolean;
    providerName: string | null;
    outage: Outage | null;
  }[];
  stats: { issuedToday: number; waiting: number; failed: number; soon: number; overdue: number };
  outages: Outage[];
  rows: Row[];
}

interface BuyerForm {
  company: string;
  taxCode: string;
  address: string;
  email: string;
  buyerName: string;
}

interface PayloadLine {
  kind: string;
  name: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  amount: number;
  amountBeforeTax: number;
  vatRate: number | null;
  vatAmount: number;
}

interface Detail {
  id: string;
  status: Status;
  statusLabel: string;
  order: { id: string; code: string; total: number; completedAt: string | null };
  buyer: BuyerForm;
  provider: string | null;
  symbol: string | null;
  number: string | null;
  lookupCode: string | null;
  lookupUrl: string | null;
  taxAuthorityCode: string | null;
  issuedAt: string | null;
  attempts: number;
  lastAttemptAt: string | null;
  nextAttemptAt: string | null;
  error: string | null;
  errorKind: string | null;
  deadline: Deadline | null;
  payload: {
    invoiceType: "VAT" | "SALES";
    lines: PayloadLine[];
    totalBeforeTax: number;
    totalTax: number;
    total: number;
  } | null;
  corrections: {
    id: string;
    kind: Kind;
    kindLabel: string;
    status: Status;
    statusLabel: string;
    reason: string;
    symbol: string | null;
    number: string | null;
    error: string | null;
    errorKind: string | null;
    by: string | null;
    approvedBy: string | null;
    at: string;
  }[];
}

interface Settings {
  provider: "off" | "mock";
  mockMode: "success" | "network-error" | "data-error";
  deadline: "same-day" | "next-working-day";
  warnHours: number;
  lookupPortal: string;
  sellerReady: boolean;
}

const TONE: Record<Status, Tone> = {
  PENDING: "gray",
  SENDING: "blue",
  ISSUED: "green",
  FAILED: "red",
  CANCELLED: "gray",
  REPLACED: "purple",
  ADJUSTED: "blue",
};

const OPEN: Status[] = ["PENDING", "SENDING", "FAILED"];
const EMPTY_BUYER: BuyerForm = { company: "", taxCode: "", address: "", email: "", buyerName: "" };

function StatusBadge({
  status,
  label,
  errorKind,
}: {
  status: Status;
  label: string;
  errorKind?: string | null;
}) {
  if (status === "PENDING" && errorKind === "network")
    return <Badge tone="amber">Chờ gửi · mất mạng</Badge>;
  return <Badge tone={TONE[status]}>{label}</Badge>;
}

function DeadlineText({ d }: { d: Deadline | null }) {
  if (!d) return <span className="text-subtle">—</span>;
  return (
    <span
      className={cn(
        "whitespace-nowrap",
        d.state === "overdue" && "font-semibold text-danger-700",
        d.state === "soon" && "font-semibold text-gold-900",
        d.state === "ok" && "text-subtle",
      )}
    >
      {d.text}
    </span>
  );
}

/** "Hồ Tây, Bờ Hồ"; nhiều hơn ba nơi thì chỉ đếm. */
const placesText = (names: string[]) =>
  names.length > 3 ? `${names.length} chi nhánh` : names.join(", ");

export function EInvoiceClient({
  systemAt,
  correctAt,
  initialStatus,
  initialView,
}: {
  /** Các chi nhánh người xem được sửa cài đặt, được thay thế, điều chỉnh, hủy hóa đơn */
  systemAt: string[];
  correctAt: string[];
  initialStatus: StatusFilter;
  initialView: "list" | "settings";
}) {
  const apiFetch = useBranchApi();
  const { all, options, nameOf } = useBranchScope();
  const merged = all && options.length > 1;
  const canSystem = systemAt.length > 0;
  const [view, setView] = useState(initialView);
  // Cài đặt là của từng chi nhánh: xem gộp thì mở ở chi nhánh chính, đổi nơi khác bằng ô chọn
  const [settingsAt, setSettingsAt] = useState(systemAt[0] ?? "");
  const [status, setStatus] = useState<StatusFilter>(initialStatus);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const url = `/api/einvoices?status=${status}${query ? `&q=${encodeURIComponent(query)}` : ""}`;
  const { data, error, reload } = useApi<ListData>(url, ["einvoice.changed", "queue.changed"]);
  const [selected, setSelected] = useState<Row | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (error) toast.error("Không tải được hóa đơn điện tử", error);
  }, [error]);
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const openRows = useMemo(() => (data?.rows ?? []).filter((r) => OPEN.includes(r.status)), [data]);
  const picked = openRows.filter((r) => checked.has(r.id));
  const places = data?.branches ?? [];
  const enabledAt = new Set(places.filter((b) => b.enabled).map((b) => b.branchId));

  async function reissueMany(rows: Row[]) {
    setBusy(true);
    let count = 0;
    try {
      // Phát hành lại là lệnh của từng chi nhánh: hóa đơn đã chọn ở nhiều nơi thì gửi mỗi nơi một lệnh
      for (const branch of new Set(rows.map((r) => r.branchId))) {
        const ids = rows.filter((r) => r.branchId === branch).map((r) => r.id);
        const r = await apiFetch<{ count: number }>("/api/einvoices/reissue", {
          body: { ids },
          branch,
        });
        count += r.count;
      }
      toast.success(`Đã cho phát hành lại ${count} hóa đơn`, "Kết quả cập nhật sau vài giây.");
      setChecked(new Set());
    } catch (e) {
      toast.error(
        "Chưa phát hành lại được",
        (count ? `Đã cho phát hành lại ${count} hóa đơn, phần còn lại chưa được. ` : "") +
          errorMessage(e),
      );
    } finally {
      setBusy(false);
      reload();
    }
  }

  const stats = data?.stats;
  const on = places.filter((b) => b.enabled);
  const off = places.filter((b) => !b.enabled);
  const lost = places.filter((b) => b.outage);
  const sending = "Hóa đơn tự gửi khi thu đủ tiền; mất mạng thì tự gửi lại.";
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Bán hàng", "Hóa đơn điện tử"]}
        title="Hóa đơn điện tử"
        description={
          !data
            ? undefined
            : !on.length
              ? "Chưa bật phát hành: hóa đơn giữ ở trạng thái chờ gửi."
              : places.length === 1
                ? `Nhà cung cấp: ${on[0].providerName}. ${sending}`
                : `${on.length}/${places.length} chi nhánh đã bật phát hành. ${sending}`
        }
      />
      {canSystem ? (
        <Tabs<"list" | "settings">
          value={view}
          onChange={setView}
          items={[
            { value: "list", label: "Hóa đơn" },
            { value: "settings", label: "Cài đặt" },
          ]}
        />
      ) : null}

      {view === "settings" && canSystem ? (
        <SettingsView
          systemAt={systemAt}
          branch={settingsAt}
          onBranch={setSettingsAt}
          onSaved={reload}
        />
      ) : (
        <>
          {off.length ? (
            <Notice tone="gold">
              Chưa bật phát hành hóa đơn điện tử
              {merged ? ` ở ${placesText(off.map((b) => nameOf(b.branchId)))}` : ""}. Hóa đơn của
              các đơn đã thu vẫn được lưu ở trạng thái chờ gửi, không báo hạn gửi.{" "}
              {off.some((b) => systemAt.includes(b.branchId)) ? (
                <button
                  className="font-semibold underline"
                  onClick={() => {
                    setSettingsAt(off.find((b) => systemAt.includes(b.branchId))!.branchId);
                    setView("settings");
                  }}
                >
                  Bật trong tab Cài đặt
                </button>
              ) : (
                "Người có quyền hệ thống bật trong tab Cài đặt."
              )}
            </Notice>
          ) : null}
          {merged && lost.length ? (
            <Notice tone="gold">
              <b>
                Mất kết nối nhà cung cấp hóa đơn ở {placesText(lost.map((b) => nameOf(b.branchId)))}
                .
              </b>{" "}
              Bán hàng, in hóa đơn vẫn bình thường; hóa đơn tự gửi lại khi có mạng, thử lại trong 7
              ngày.
            </Notice>
          ) : null}
          {(merged ? [] : lost).map(({ branchId, outage }) =>
            outage ? (
              <Notice key={branchId} tone="gold">
                <div className="flex items-start gap-3">
                  <CloudOff size={18} className="mt-0.5 shrink-0" />
                  <div>
                    <b>Mất kết nối nhà cung cấp hóa đơn từ {formatDateTime(outage.startedAt)}</b> (
                    {outage.failures} lần gửi lỗi). Bán hàng, in hóa đơn vẫn bình thường; hóa đơn tự
                    gửi lại khi có mạng, thử lại trong 7 ngày.
                    {outage.lastError ? (
                      <div className="mt-1 text-xs opacity-80">
                        Lỗi gần nhất: {outage.lastError}
                      </div>
                    ) : null}
                  </div>
                </div>
              </Notice>
            ) : null,
          )}

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Đã phát hành hôm nay" value={stats?.issuedToday ?? "—"} tone="brand" />
            <Stat label="Chờ gửi" value={stats?.waiting ?? "—"} />
            <Stat
              label="Lỗi cần xử lý"
              value={stats?.failed ?? "—"}
              tone={stats?.failed ? "danger" : undefined}
            />
            <Stat
              label="Sắp quá hạn, quá hạn gửi"
              value={stats ? stats.soon + stats.overdue : "—"}
              hint={stats?.overdue ? `${stats.overdue} hóa đơn đã quá hạn` : undefined}
              tone={stats?.overdue ? "danger" : undefined}
            />
          </div>

          <Card className="min-w-0 pb-4">
            <div className="flex flex-wrap items-center gap-3 px-5 pt-4">
              <Tabs<StatusFilter>
                value={status}
                onChange={(v) => {
                  setStatus(v);
                  setChecked(new Set());
                }}
                className="flex-1 border-b-0"
                items={[
                  { value: "all", label: "Tất cả" },
                  { value: "waiting", label: "Chờ gửi", badge: stats?.waiting || undefined },
                  { value: "failed", label: "Lỗi", badge: stats?.failed || undefined },
                  { value: "issued", label: "Đã phát hành" },
                  { value: "corrected", label: "Đã thay thế, điều chỉnh, hủy" },
                ]}
              />
              <Find q={q} set={setQ} hint="Mã đơn, tên đơn vị, MST, số HĐ" />
            </div>
            {picked.length ? (
              <div className="mx-5 mt-3 flex flex-wrap items-center gap-3 rounded-xl bg-sunk px-4 py-2 text-sm">
                <span>
                  Đã chọn <b>{picked.length}</b> hóa đơn
                </span>
                <Button
                  variant="primary"
                  loading={busy}
                  disabled={picked.some((r) => !enabledAt.has(r.branchId))}
                  onClick={() => void reissueMany(picked)}
                >
                  Phát hành lại
                </Button>
                <Button onClick={() => setChecked(new Set())}>Bỏ chọn</Button>
                {merged && picked.some((r) => !enabledAt.has(r.branchId)) ? (
                  <span className="text-subtle">
                    Bỏ chọn hóa đơn của chi nhánh chưa bật phát hành.
                  </span>
                ) : null}
              </div>
            ) : null}
            <div className="admin-table-wrap thin-scroll mt-3 overflow-x-auto">
              <table className="admin-table admin-select-table w-full text-sm">
                <thead>
                  <tr className="border-b border-line-soft text-left text-[13px] text-subtle">
                    <th className="w-8 py-2.5">
                      <Checkbox
                        checked={openRows.length > 0 && picked.length === openRows.length}
                        indeterminate={picked.length > 0 && picked.length < openRows.length}
                        disabled={openRows.length === 0}
                        onChange={(v) => setChecked(new Set(v ? openRows.map((r) => r.id) : []))}
                        aria-label="Chọn tất cả hóa đơn chưa phát hành"
                      />
                    </th>
                    <th className="font-semibold">Hóa đơn</th>
                    {merged ? <th className="font-semibold">Chi nhánh</th> : null}
                    <th className="font-semibold">Giờ bán</th>
                    <th className="font-semibold">Người mua</th>
                    <th data-number>Tổng tiền</th>
                    <th className="pl-4 font-semibold">Trạng thái</th>
                    <th className="font-semibold">Ký hiệu · số</th>
                    <th className="font-semibold">Hạn gửi</th>
                  </tr>
                </thead>
                <tbody>
                  {data?.rows.map((r) => (
                    <tr
                      key={r.id}
                      aria-selected={checked.has(r.id)}
                      onClick={() => setSelected(r)}
                      className={cn(
                        "cursor-pointer border-b border-line-soft align-top last:border-0 hover:bg-sunk",
                        selected?.id === r.id && "bg-brand-50 hover:bg-brand-50",
                      )}
                    >
                      <td className="py-3" onClick={(e) => e.stopPropagation()}>
                        {OPEN.includes(r.status) ? (
                          <Checkbox
                            checked={checked.has(r.id)}
                            onChange={(v) => {
                              const next = new Set(checked);
                              if (v) next.add(r.id);
                              else next.delete(r.id);
                              setChecked(next);
                            }}
                            aria-label={"Chọn hóa đơn " + r.orderCode}
                          />
                        ) : null}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="row-name text-brand-700"
                          aria-label={"Xem hóa đơn " + r.orderCode}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelected(r);
                          }}
                        >
                          {r.orderCode}
                        </button>
                      </td>
                      {merged ? (
                        <td data-label="Chi nhánh">
                          <BranchName id={r.branchId} />
                        </td>
                      ) : null}
                      <td data-label="Giờ bán" className="num">
                        {r.completedAt ? formatDateTime(r.completedAt) : "—"}
                      </td>
                      <td
                        data-label="Người mua"
                        className="max-w-[220px] wrap-anywhere"
                        title={r.buyer}
                      >
                        {r.buyer}
                      </td>
                      <td data-label="Tổng tiền" data-number className="num font-semibold">
                        {formatMoney(r.total)}
                      </td>
                      <td data-label="Trạng thái">
                        <StatusBadge
                          status={r.status}
                          label={r.statusLabel}
                          errorKind={r.errorKind}
                        />
                        {r.status === "FAILED" && r.error ? (
                          <div className="mt-1 max-w-[340px] text-xs text-danger-700">
                            {r.error}
                          </div>
                        ) : null}
                        {r.correction && r.correction.status !== "ISSUED" ? (
                          <div className="mt-1 text-xs text-subtle">
                            {r.correction.kindLabel}:{" "}
                            {r.correction.status === "FAILED" ? "lỗi" : "đang gửi"}
                          </div>
                        ) : null}
                      </td>
                      <td data-label="Ký hiệu · số" className="num">
                        {r.number ? `${r.symbol} · ${r.number}` : "—"}
                      </td>
                      <td data-label="Hạn gửi">
                        <DeadlineText d={r.deadline} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {data && data.rows.length === 0 ? (
                <Empty title="Không có hóa đơn nào">
                  Hóa đơn điện tử được tạo khi đơn thu đủ tiền.
                </Empty>
              ) : null}
            </div>
          </Card>

          <OutageLog outages={data?.outages ?? []} />
          {selected ? (
            <BranchIn branch={selected.branchId}>
              <DetailPanel
                key={selected.id}
                id={selected.id}
                enabled={enabledAt.has(selected.branchId)}
                canCorrect={correctAt.includes(selected.branchId)}
                onClose={() => setSelected(null)}
                onChanged={reload}
              />
            </BranchIn>
          ) : null}
        </>
      )}
    </div>
  );
}

function BuyerFields({ value, onChange }: { value: BuyerForm; onChange: (v: BuyerForm) => void }) {
  const apiFetch = useBranchApi();
  const [looking, setLooking] = useState(false);
  const set = (patch: Partial<BuyerForm>) => onChange({ ...value, ...patch });
  async function lookup() {
    setLooking(true);
    try {
      const r = await apiFetch<
        { found: true; name: string; address: string } | { found: false; message: string }
      >(`/api/einvoices/tax-code?code=${encodeURIComponent(value.taxCode.trim())}`);
      if (r.found) {
        set({ company: r.name, address: r.address });
        toast.success("Đã điền tên và địa chỉ theo mã số thuế");
      } else toast.error(r.message);
    } catch (e) {
      toast.error("Không tra cứu được", errorMessage(e));
    } finally {
      setLooking(false);
    }
  }
  return (
    <div className="flex flex-col gap-3">
      <Field label="Mã số thuế">
        <div className="flex gap-2">
          <Input
            value={value.taxCode}
            onChange={(e) => set({ taxCode: e.target.value })}
            inputMode="numeric"
            placeholder="10 chữ số, chi nhánh thêm -XXX"
          />
          <Button
            loading={looking}
            disabled={!/^(\d{10}(-\d{3})?|\d{12})$/.test(value.taxCode.trim())}
            onClick={() => void lookup()}
          >
            Tra cứu
          </Button>
        </div>
      </Field>
      <Field label="Tên đơn vị">
        <Input value={value.company} onChange={(e) => set({ company: e.target.value })} />
      </Field>
      <Field label="Địa chỉ">
        <Input value={value.address} onChange={(e) => set({ address: e.target.value })} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Email nhận hóa đơn">
          <Input
            value={value.email}
            onChange={(e) => set({ email: e.target.value })}
            type="email"
          />
        </Field>
        <Field label="Người mua">
          <Input value={value.buyerName} onChange={(e) => set({ buyerName: e.target.value })} />
        </Field>
      </div>
    </div>
  );
}

const buyerBody = (b: BuyerForm) =>
  b.taxCode.trim() || b.company.trim()
    ? {
        taxCode: b.taxCode.trim(),
        company: b.company.trim(),
        address: b.address.trim(),
        email: b.email.trim(),
        buyerName: b.buyerName.trim(),
      }
    : null;

function DetailPanel({
  id,
  enabled,
  canCorrect,
  onClose,
  onChanged,
}: {
  id: string;
  enabled: boolean;
  canCorrect: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const apiFetch = useBranchApi();
  const { options, selected: branch, nameOf } = useBranchScope();
  const { data, reload } = useApi<Detail>(`/api/einvoices/${id}`, ["einvoice.changed"]);
  const [buyer, setBuyer] = useState<BuyerForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [showPayload, setShowPayload] = useState(false);
  const [correct, setCorrect] = useState<Kind | null>(null);
  if (!data)
    return (
      <Dialog
        open
        placement="right"
        className="max-w-[480px]"
        title="Chi tiết hóa đơn điện tử"
        onClose={onClose}
      >
        <p role="status" className="text-sm text-subtle">
          Đang tải…
        </p>
      </Dialog>
    );
  const open = OPEN.includes(data.status);
  const form = buyer ?? data.buyer;
  const edited = !!buyer && JSON.stringify(buyer) !== JSON.stringify(data.buyer);
  const correctable = canCorrect && (data.status === "ISSUED" || data.status === "ADJUSTED");
  const pendingCorrection = data.corrections.some(
    (c) => c.status !== "ISSUED" && c.status !== "FAILED",
  );

  async function reissue() {
    setBusy(true);
    try {
      await apiFetch("/api/einvoices/reissue", {
        body: edited ? { ids: [id], buyer: buyerBody(form) } : { ids: [id] },
      });
      toast.success("Đã cho phát hành lại", "Kết quả cập nhật sau vài giây.");
      setBuyer(null);
      reload();
      onChanged();
    } catch (e) {
      toast.error("Chưa phát hành lại được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const info: [string, React.ReactNode][] = [
    ...(branch && options.length > 1 ? [["Chi nhánh", nameOf(branch)] as [string, string]] : []),
    ["Giờ bán", data.order.completedAt ? formatDateTime(data.order.completedAt) : "—"],
    [
      "Tổng tiền",
      <span key="t" className="num font-semibold">
        {formatMoney(data.order.total)}
      </span>,
    ],
    ["Ký hiệu · số", data.number ? `${data.symbol} · ${data.number}` : "—"],
    ["Mã tra cứu", data.lookupCode ?? "—"],
    ["Mã cơ quan thuế", data.taxAuthorityCode ?? "—"],
    ["Hạn gửi", <DeadlineText key="d" d={data.deadline} />],
    [
      "Số lần gửi",
      data.attempts
        ? `${data.attempts}${data.lastAttemptAt ? `, lần cuối ${formatTime(data.lastAttemptAt)}` : ""}${data.nextAttemptAt && open ? `, thử lại lúc ${formatTime(data.nextAttemptAt)}` : ""}`
        : "Chưa gửi",
    ],
  ];

  return (
    <Dialog
      open
      placement="right"
      className="max-w-[480px]"
      label="Chi tiết hóa đơn điện tử"
      title={`Hóa đơn ${data.order.code}`}
      onClose={onClose}
      description={
        <StatusBadge status={data.status} label={data.statusLabel} errorKind={data.errorKind} />
      }
    >
      <div className="flex flex-col gap-4 text-sm">
        {data.error ? (
          <Notice tone={data.errorKind === "data" ? "red" : "gold"}>
            <b>{data.errorKind === "data" ? "Lỗi dữ liệu: " : "Chưa gửi được: "}</b>
            {data.error}
            {data.errorKind === "data" ? (
              <div className="mt-1">Sửa thông tin bên dưới rồi bấm &quot;Phát hành lại&quot;.</div>
            ) : (
              <div className="mt-1">Hóa đơn tự gửi lại khi có mạng, không cần làm gì.</div>
            )}
          </Notice>
        ) : null}
        <dl className="grid grid-cols-[130px_1fr] gap-x-3 gap-y-1.5">
          {info.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-subtle">{k}</dt>
              <dd className="min-w-0 break-words">{v}</dd>
            </div>
          ))}
        </dl>

        {open ? (
          <div className="flex flex-col gap-3 border-t border-line-soft pt-4">
            <div className="font-semibold">Thông tin người mua</div>
            <BuyerFields value={form} onChange={setBuyer} />
            <div className="text-xs text-subtle">
              Để trống mã số thuế và tên đơn vị nếu khách không lấy hóa đơn công ty.
            </div>
            <div className="flex gap-2">
              <Button
                variant="primary"
                loading={busy}
                disabled={!enabled}
                onClick={() => void reissue()}
              >
                Phát hành lại
              </Button>
              {edited ? <Button onClick={() => setBuyer(null)}>Hoàn tác</Button> : null}
            </div>
          </div>
        ) : (
          <div className="border-t border-line-soft pt-4">
            <div className="font-semibold">Người mua</div>
            <div className="mt-1">
              {data.buyer.company ? (
                <>
                  {data.buyer.company} · MST {data.buyer.taxCode}
                  {data.buyer.address ? (
                    <div className="text-subtle">{data.buyer.address}</div>
                  ) : null}
                </>
              ) : (
                "Khách lẻ, không lấy thông tin"
              )}
            </div>
          </div>
        )}

        {correctable ? (
          <div className="flex flex-col gap-2 border-t border-line-soft pt-4">
            <div className="font-semibold">Sai sót sau khi phát hành</div>
            <div className="flex flex-wrap gap-2">
              <Button disabled={pendingCorrection || !enabled} onClick={() => setCorrect("ADJUST")}>
                Điều chỉnh
              </Button>
              <Button
                disabled={pendingCorrection || !enabled}
                onClick={() => setCorrect("REPLACE")}
              >
                Thay thế
              </Button>
              {data.status === "ISSUED" ? (
                <Button
                  variant="danger"
                  disabled={pendingCorrection || !enabled}
                  onClick={() => setCorrect("CANCEL")}
                >
                  Hủy hóa đơn
                </Button>
              ) : null}
            </div>
            <div className="text-xs text-subtle">
              Điều chỉnh: sửa thông tin người mua. Thay thế: lập hóa đơn mới thay hóa đơn sai. Hủy:
              chỉ khi nhà cung cấp cho phép. Điều chỉnh tiền làm cùng hoàn tiền (giai đoạn sau).
            </div>
          </div>
        ) : null}

        {data.corrections.length ? (
          <div className="border-t border-line-soft pt-4">
            <div className="font-semibold">Lịch sử sửa hóa đơn</div>
            <ul className="mt-2 flex flex-col gap-2">
              {data.corrections.map((c) => (
                <li key={c.id} className="rounded-ctl bg-sunk px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <b>{c.kindLabel}</b>
                    <Badge
                      tone={
                        c.status === "ISSUED" ? "green" : c.status === "FAILED" ? "red" : "gray"
                      }
                    >
                      {c.status === "PENDING" && c.errorKind === "network"
                        ? "Chờ gửi · mất mạng"
                        : c.statusLabel}
                    </Badge>
                    {c.number ? (
                      <span className="num text-xs">{`${c.symbol} · ${c.number}`}</span>
                    ) : null}
                  </div>
                  <div className="mt-1 text-xs text-subtle">
                    {formatDateTime(c.at)} · {c.by}
                    {c.approvedBy ? `, duyệt: ${c.approvedBy}` : ""} · Lý do: {c.reason}
                  </div>
                  {c.error ? <div className="mt-1 text-xs text-danger-700">{c.error}</div> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {data.payload ? (
          <div className="border-t border-line-soft pt-4">
            <button
              className="font-semibold text-brand-700"
              onClick={() => setShowPayload((v) => !v)}
            >
              {showPayload ? "Ẩn dữ liệu gửi đi" : "Xem dữ liệu gửi đi"}
            </button>
            {showPayload ? <PayloadTable payload={data.payload} /> : null}
          </div>
        ) : null}
      </div>
      {correct ? (
        <CorrectionDialog
          kind={correct}
          detail={data}
          onClose={() => setCorrect(null)}
          onDone={() => {
            setCorrect(null);
            reload();
            onChanged();
          }}
        />
      ) : null}
    </Dialog>
  );
}

function PayloadTable({ payload }: { payload: NonNullable<Detail["payload"]> }) {
  const vat = payload.invoiceType === "VAT";
  return (
    <div className="mt-2 overflow-x-auto">
      <div className="mb-1 text-xs text-subtle">
        {vat ? "Hóa đơn giá trị gia tăng" : "Hóa đơn bán hàng"}
      </div>
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b border-line-soft text-left text-subtle">
            <th className="py-1.5 font-semibold">Nội dung</th>
            <th className="text-right font-semibold">SL</th>
            <th className="text-right font-semibold">{vat ? "Chưa thuế" : "Thành tiền"}</th>
            {vat ? <th className="text-right font-semibold">Thuế</th> : null}
          </tr>
        </thead>
        <tbody>
          {payload.lines.map((l, i) => (
            <tr key={i} className="border-b border-line-soft last:border-0">
              <td className="py-1.5 pr-2">
                {l.name}
                {vat && l.vatRate !== null ? (
                  <span className="text-subtle"> · {l.vatRate}%</span>
                ) : null}
                {vat && l.vatRate === null ? <span className="text-subtle"> · KCT</span> : null}
              </td>
              <td className="num text-right">{l.quantity.toLocaleString("vi-VN")}</td>
              <td className="num text-right">{formatMoney(l.amountBeforeTax)}</td>
              {vat ? <td className="num text-right">{formatMoney(l.vatAmount)}</td> : null}
            </tr>
          ))}
        </tbody>
        <tfoot>
          {vat ? (
            <>
              <tr>
                <td className="pt-2 text-subtle" colSpan={2}>
                  Cộng tiền hàng
                </td>
                <td className="num pt-2 text-right" colSpan={2}>
                  {formatMoney(payload.totalBeforeTax)}
                </td>
              </tr>
              <tr>
                <td className="text-subtle" colSpan={2}>
                  Tiền thuế
                </td>
                <td className="num text-right" colSpan={2}>
                  {formatMoney(payload.totalTax)}
                </td>
              </tr>
            </>
          ) : null}
          <tr className="font-semibold">
            <td className="pt-1" colSpan={2}>
              Tổng thanh toán
            </td>
            <td className="num pt-1 text-right" colSpan={vat ? 2 : 1}>
              {formatMoney(payload.total)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

const KIND_TEXT: Record<Kind, { title: string; what: string; button: string }> = {
  ADJUST: {
    title: "Điều chỉnh hóa đơn",
    what: "điều chỉnh hóa đơn điện tử",
    button: "Gửi điều chỉnh",
  },
  REPLACE: {
    title: "Thay thế hóa đơn",
    what: "thay thế hóa đơn điện tử",
    button: "Lập hóa đơn thay thế",
  },
  CANCEL: { title: "Hủy hóa đơn", what: "hủy hóa đơn điện tử", button: "Hủy hóa đơn" },
};

function CorrectionDialog({
  kind,
  detail,
  onClose,
  onDone,
}: {
  kind: Kind;
  detail: Detail;
  onClose: () => void;
  onDone: () => void;
}) {
  const withApproval = useApproval();
  const apiFetch = useBranchApi();
  const [reason, setReason] = useState("");
  const [buyer, setBuyer] = useState<BuyerForm>(detail.buyer.company ? detail.buyer : EMPTY_BUYER);
  const [busy, setBusy] = useState(false);
  const t = KIND_TEXT[kind];

  async function submit() {
    setBusy(true);
    try {
      await withApproval({ permission: P.REFUND, what: t.what }, (approval) =>
        apiFetch(`/api/einvoices/${detail.id}/corrections`, {
          body: {
            kind,
            reason: reason.trim(),
            ...(kind === "CANCEL" ? {} : { buyer: buyerBody(buyer) }),
          },
          approval,
        }),
      );
      toast.success("Đã gửi yêu cầu", "Kết quả cập nhật sau vài giây.");
      onDone();
    } catch (e) {
      if (!(e instanceof ApprovalCancelled)) toast.error("Chưa gửi được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={`${t.title} ${detail.number ? `${detail.symbol} · ${detail.number}` : detail.order.code}`}
      description={
        kind === "CANCEL"
          ? "Hóa đơn bị hủy không còn giá trị. Chỉ hủy khi nhà cung cấp và cơ quan thuế cho phép."
          : kind === "REPLACE"
            ? "Lập hóa đơn mới cùng nội dung món, tiền với thông tin người mua đúng; hóa đơn gốc chuyển sang đã thay thế."
            : "Gửi hóa đơn điều chỉnh thông tin người mua; hóa đơn gốc chuyển sang đã điều chỉnh."
      }
      footer={
        <>
          <Button onClick={onClose}>Đóng</Button>
          <Button
            variant={kind === "CANCEL" ? "danger" : "primary"}
            loading={busy}
            disabled={reason.trim().length < 3}
            onClick={() => void submit()}
          >
            {t.button}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {kind !== "CANCEL" ? <BuyerFields value={buyer} onChange={setBuyer} /> : null}
        <Field label="Lý do" hint="Ghi vào nhật ký thao tác và gửi kèm cho nhà cung cấp.">
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} />
        </Field>
      </div>
    </Dialog>
  );
}

function OutageLog({ outages }: { outages: Outage[] }) {
  const { all, options, nameOf } = useBranchScope();
  const merged = all && options.length > 1;
  return (
    <Card className="pb-4">
      <CardHeader
        title="Nhật ký mất kết nối"
        description="Các lần không gửi được do mất mạng hoặc nhà cung cấp gián đoạn."
      />
      {outages.length ? (
        <ul className="mt-2 flex flex-col px-5 text-sm">
          {outages.map((o) => (
            <li key={o.id} className="border-b border-line-soft py-2 last:border-0">
              <div className="flex items-center justify-between gap-2">
                <span className="num">
                  {merged ? `${nameOf(o.branchId)} · ` : ""}
                  {formatDateTime(o.startedAt)} →{" "}
                  {o.endedAt ? formatDateTime(o.endedAt) : "đang mất"}
                </span>
                <Badge tone={o.endedAt ? "gray" : "amber"}>{o.failures} lần lỗi</Badge>
              </div>
              {o.lastError ? <div className="mt-0.5 text-xs text-subtle">{o.lastError}</div> : null}
            </li>
          ))}
        </ul>
      ) : (
        <div className="px-5 pt-3 text-sm text-subtle">Chưa có lần mất kết nối nào.</div>
      )}
    </Card>
  );
}

/** Cài đặt là của từng chi nhánh. Đang xem tất cả thì có ô chọn chi nhánh, xem và lưu đúng nơi đã chọn. */
function SettingsView({
  systemAt,
  branch,
  onBranch,
  onSaved,
}: {
  systemAt: string[];
  branch: string;
  onBranch: (id: string) => void;
  onSaved: () => void;
}) {
  const ask = useConfirm();
  const { all, options } = useBranchScope();
  if (!all) return <SettingsCard onSaved={onSaved} />;
  const choices = options.filter((b) => systemAt.includes(b.id));

  async function choose(id: string) {
    if (
      hasUnsaved() &&
      !(await ask({
        title: "Bỏ thay đổi chưa lưu?",
        message: "Cài đặt còn thay đổi chưa lưu. Đổi chi nhánh thì các thay đổi đó sẽ mất.",
        action: "Đổi chi nhánh",
        danger: true,
      }))
    )
      return;
    onBranch(id);
  }

  return (
    <>
      <Card className="flex flex-wrap items-center gap-3 p-5">
        <span className="text-sm font-semibold">Cài đặt của</span>
        <BranchSelect items={choices} value={branch} onPick={(id) => void choose(id)} />
        <span className="text-[13px] text-subtle">
          Bật phát hành, nhà cung cấp và hạn gửi là cài đặt của từng chi nhánh.
        </span>
      </Card>
      <BranchIn key={branch} branch={branch}>
        <SettingsCard onSaved={onSaved} />
      </BranchIn>
    </>
  );
}

function SettingsCard({ onSaved }: { onSaved: () => void }) {
  const apiFetch = useBranchApi();
  const link = useBranchLink();
  const { place } = useBranchScope();
  const { data, setData } = useApi<Settings>("/api/einvoices/settings", []);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  const form = draft ?? data;
  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(data);
  useUnsaved(dirty);
  if (!form) return <Card className="h-40">{null}</Card>;
  const set = (patch: Partial<Settings>) => setDraft({ ...form, ...patch });

  async function save() {
    if (!form) return;
    setSaving(true);
    try {
      const next = await apiFetch<Settings & { sent: number }>("/api/einvoices/settings", {
        method: "PUT",
        body: {
          provider: form.provider,
          mockMode: form.mockMode,
          deadline: form.deadline,
          warnHours: form.warnHours,
          lookupPortal: form.lookupPortal.trim(),
        },
      });
      const { sent, ...rest } = next;
      setData(rest);
      setDraft(null);
      toast.success(
        "Đã lưu cài đặt hóa đơn điện tử",
        sent ? `Đang gửi ${sent} hóa đơn chờ gửi.` : undefined,
      );
      onSaved();
    } catch (e) {
      toast.error("Chưa lưu được", errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="pb-5">
      <CardHeader title="Cài đặt hóa đơn điện tử" description={place} />
      <div className="mt-4 grid gap-x-5 gap-y-4 px-5 lg:grid-cols-2">
        {!form.sellerReady ? (
          <Notice tone="red" className="col-span-full">
            Chưa đủ tên, địa chỉ, mã số thuế của quán nên hóa đơn sẽ bị lỗi dữ liệu.{" "}
            <Link href={link("/quan-ly/cai-dat")} className="font-semibold underline">
              Khai báo ở Cài đặt chung
            </Link>
          </Notice>
        ) : null}
        <Field
          label="Nhà cung cấp"
          hint="Tắt: hóa đơn giữ chờ gửi, không báo hạn. Bật: gửi ngay mọi hóa đơn đang chờ. Nhà cung cấp thật thêm khi quán có tài khoản."
        >
          <Select
            value={form.provider}
            onChange={(e) => set({ provider: e.target.value as Settings["provider"] })}
          >
            <option value="off">Tắt, chưa phát hành</option>
            <option value="mock">Thử nghiệm (giả lập, không gửi cơ quan thuế)</option>
          </Select>
        </Field>
        {form.provider === "mock" ? (
          <Field label="Chế độ thử nghiệm" hint="Dùng để tập xử lý khi mất mạng, khi dữ liệu sai.">
            <Select
              value={form.mockMode}
              onChange={(e) => set({ mockMode: e.target.value as Settings["mockMode"] })}
            >
              <option value="success">Phát hành thành công</option>
              <option value="network-error">Giả lập mất mạng</option>
              <option value="data-error">Giả lập lỗi dữ liệu</option>
            </Select>
          </Field>
        ) : null}
        <Field
          label="Hạn gửi"
          hint="Theo cách quán đăng ký với cơ quan thuế; hỏi kế toán nếu chưa rõ."
        >
          <Select
            value={form.deadline}
            onChange={(e) => set({ deadline: e.target.value as Settings["deadline"] })}
          >
            <option value="same-day">Trong ngày lập hóa đơn (hết 23:59)</option>
            <option value="next-working-day">Ngày làm việc tiếp theo (bỏ thứ Bảy, Chủ nhật)</option>
          </Select>
        </Field>
        <Field label="Báo sắp quá hạn trước">
          <Select
            value={form.warnHours}
            onChange={(e) => set({ warnHours: Number(e.target.value) })}
          >
            {[1, 2, 3, 4, 6, 8, 12].map((h) => (
              <option key={h} value={h}>
                {h} giờ
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Trang tra cứu hóa đơn"
          hint="In thành mã QR trên hóa đơn khi nhà cung cấp không trả đường dẫn tra cứu riêng. Để trống thì chỉ in mã tra cứu."
        >
          <Input
            value={form.lookupPortal}
            onChange={(e) => set({ lookupPortal: e.target.value })}
            placeholder="https://..."
            spellCheck={false}
          />
        </Field>
        <div className="col-span-full flex gap-2">
          <Button variant="primary" loading={saving} disabled={!dirty} onClick={() => void save()}>
            Lưu cài đặt
          </Button>
          {dirty ? <Button onClick={() => setDraft(null)}>Hủy</Button> : null}
        </div>
      </div>
    </Card>
  );
}
