"use client";

import { buttonClass } from "@/components/ui/button";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Printer as PrinterIcon, ChefHat, Settings2 } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Notice } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox, Field, Input, Select, Switch } from "@/components/ui/field";
import { Dialog } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi, useBranchLink, useBranchScope } from "@/lib/client/branch-scope";
import { useServerEvents } from "@/lib/client/events";
import { useApi } from "@/lib/client/use-api";
import type { AgentList } from "@/modules/printing/agents";
import { AgentsCard, type AgentDevice } from "./agents-card";
import { PrintModeCard } from "./print-mode-card";

interface PrinterRow {
  id: string;
  name: string;
  via: "server" | "agent";
  agentId: string | null;
  windowsName: string | null;
  host: string;
  port: number;
  paperWidth: 58 | 80;
  purposes: string[];
  active: boolean;
  ok: boolean;
  error: string | null;
  tested: boolean;
}
type PrinterDraft = Omit<PrinterRow, "id" | "ok" | "error" | "tested"> & { id: string | null };
interface StationRow {
  id: string;
  name: string;
  printerId: string | null;
  backupPrinterId: string | null;
  sortOrder: number;
  active: boolean;
  copies: number;
  oneItemPerTicket: boolean;
  categoryIds: string[];
  productCount: number;
  directProductCount: number;
}
interface CategoryRow {
  id: string;
  name: string;
  parentId: string | null;
  stationId: string | null;
  active: boolean;
}
type StationDraft = Omit<StationRow, "id" | "productCount" | "directProductCount"> & {
  id: string | null;
};

const NEW_PRINTER: PrinterDraft = {
  id: null,
  name: "",
  via: "server",
  agentId: null,
  windowsName: null,
  host: "",
  port: 9100,
  paperWidth: 80,
  purposes: ["kitchen"],
  active: true,
};

const AGENT_EVENTS = ["agent.changed", "printer.status", "branches.changed"];

/** Máy in đã khai báo có phải máy trạm vừa tìm thấy không. */
function sameDevice(p: Pick<PrinterRow, "windowsName" | "host" | "port">, d: AgentDevice): boolean {
  return d.kind === "windows"
    ? p.windowsName === d.name
    : !p.windowsName && p.host === d.host && p.port === d.port;
}

const PURPOSES = [
  { value: "receipt", label: "Hóa đơn, tạm tính" },
  { value: "kitchen", label: "Phiếu bếp" },
  { value: "label", label: "Tem dán ly" },
];

/** Nhóm món dạng cây (nhóm con thụt lề) để chọn nhóm về khu. */
function categoryTree(categories: CategoryRow[]) {
  const out: (CategoryRow & { depth: number })[] = [];
  const walk = (parentId: string | null, depth: number) => {
    for (const c of categories.filter((x) => x.parentId === parentId)) {
      out.push({ ...c, depth });
      walk(c.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

interface StationsProps {
  printEnabled: boolean;
  printVia: "browser" | "printer";
  browserPaper: 58 | 80;
  canSettings: boolean;
  printers: PrinterRow[];
  stations: StationRow[];
  categories: CategoryRow[];
  unassignedCount: number;
}
const declaredBy = (printers: PrinterRow[], agentId: string, d: AgentDevice) =>
  printers.some((p) => p.via === "agent" && p.agentId === agentId && sameDevice(p, d));

export function StationsClient({
  printEnabled,
  printVia,
  browserPaper,
  canSettings,
  printers,
  stations,
  categories,
  unassignedCount,
}: StationsProps) {
  const router = useRouter();
  const apiFetch = useBranchApi();
  const link = useBranchLink();
  const { selected: branchId, place } = useBranchScope();
  const [printerDraft, setPrinterDraft] = useState<PrinterDraft | null>(null);
  const agents = useApi<AgentList>("/api/admin/print-agents", AGENT_EVENTS);
  const agentList = agents.data?.agents ?? [];
  const draftAgent = agentList.find((a) => a.id === printerDraft?.agentId) ?? null;
  const draftDevice = printerDraft && draftAgent?.devices.find((d) => sameDevice(printerDraft, d));
  const [stationDraft, setStationDraft] = useState<StationDraft | null>(null);
  const [busy, setBusy] = useState(false);
  // Trang Quản lý nghe tin của mọi chi nhánh nên không giữ trạng thái in bếp theo tin báo (useKitchenPrint chỉ
  // đúng với chi nhánh đăng nhập): tin của chi nhánh này tới thì tải lại số liệu của nó.
  useServerEvents(["printer.status", "kitchen.print"], (e) => {
    const from = (e as { branchId?: string }).branchId;
    if (!from || from === branchId) router.refresh();
  });

  const agentNameOf = (id: string | null) => agentList.find((a) => a.id === id)?.name ?? "Trạm in";
  const whereOf = (p: PrinterRow) => {
    const at = p.windowsName ?? (p.host === "file" ? "In ra file ảnh" : `${p.host}:${p.port}`);
    return p.via === "agent" ? `${agentNameOf(p.agentId)} · ${at}` : at;
  };
  const pickDevice = (d: AgentDevice, extra: Partial<PrinterDraft> = {}) =>
    setPrinterDraft((cur) => ({
      ...(cur ?? NEW_PRINTER),
      ...extra,
      ...(d.kind === "windows"
        ? { windowsName: d.name, host: "", port: 0 }
        : { windowsName: null, host: d.host, port: d.port }),
    }));

  const printerName = (id: string | null) => printers.find((p) => p.id === id)?.name ?? "Chưa gán";
  const stationName = (id: string | null) => stations.find((s) => s.id === id)?.name ?? null;
  const catName = (id: string) => categories.find((c) => c.id === id)?.name ?? "";
  const tree = categoryTree(categories);

  async function savePrinter() {
    if (!printerDraft) return;
    setBusy(true);
    try {
      const { id, name, via, agentId, windowsName, host, port, paperWidth, purposes, active } =
        printerDraft;
      const body = {
        name,
        via,
        agentId,
        windowsName,
        host,
        port,
        paperWidth,
        purposes,
        active,
      };
      if (id) await apiFetch(`/api/admin/printers/${id}`, { method: "PUT", body });
      else await apiFetch("/api/admin/printers", { body });
      toast.success("Đã lưu máy in");
      setPrinterDraft(null);
      router.refresh();
    } catch (e) {
      toast.error("Không lưu được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function saveStation() {
    if (!stationDraft) return;
    setBusy(true);
    try {
      const { id, ...body } = stationDraft;
      if (id) await apiFetch(`/api/admin/stations/${id}`, { method: "PUT", body });
      else await apiFetch("/api/admin/stations", { body });
      toast.success("Đã lưu khu chế biến");
      setStationDraft(null);
      router.refresh();
    } catch (e) {
      toast.error("Không lưu được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function testPrint(p: PrinterRow) {
    try {
      await apiFetch("/api/admin/print-test", { body: { printerId: p.id } });
      toast.success(
        `Đã gửi lệnh in thử tới ${p.name}`,
        p.host === "file"
          ? "Máy in thử: ảnh phiếu được lưu trong thư mục tmp/print trên máy chủ."
          : "Xem tiến trình ở Hàng đợi, sao lưu.",
      );
    } catch (e) {
      toast.error("Không in thử được", errorMessage(e));
    }
  }

  function toggleCategory(catId: string, on: boolean) {
    if (!stationDraft) return;
    setStationDraft({
      ...stationDraft,
      categoryIds: on
        ? [...stationDraft.categoryIds, catId]
        : stationDraft.categoryIds.filter((x) => x !== catId),
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Quán", "Khu chế biến, máy in"]}
        title="Khu chế biến, máy in"
        description="Chọn máy in chính và máy dự phòng cho từng khu chế biến."
        actions={
          canSettings && (
            <Link href={link("/quan-ly/cai-dat?tab=goi-mon")} className={buttonClass()}>
              <Settings2 size={16} aria-hidden />
              Cài đặt in phiếu bếp
            </Link>
          )
        }
      />
      <PrintModeCard
        kitchenPrint={printEnabled}
        printVia={printVia}
        paper={browserPaper}
        canSettings={canSettings}
        hasReceiptPrinter={printers.some((p) => p.active && p.purposes.includes("receipt"))}
      />
      <AgentsCard
        {...agents}
        canSettings={canSettings}
        declared={(agentId, d) => declaredBy(printers, agentId, d)}
        onAddPrinter={(agent, device) =>
          pickDevice(device, {
            via: "agent",
            agentId: agent.id,
            name: device.kind === "windows" ? device.name : "",
          })
        }
      />
      {printEnabled && unassignedCount > 0 ? (
        <Notice tone="gold">
          Có {unassignedCount} món đang bán chưa về khu chế biến nào nên sẽ không ra phiếu bếp (đúng
          với nước đóng chai, khăn lạnh…). Gán nhóm món cho khu ở dưới, hoặc đổi khu cho từng món ở
          trang{" "}
          <Link className="font-semibold underline" href={link("/quan-ly/mon")}>
            Món
          </Link>
          .
        </Notice>
      ) : null}
      <div className="grid gap-5 xl:grid-cols-2">
        <Card className="pb-5">
          <CardHeader
            title="Khu chế biến"
            description="Bếp nóng, bếp lạnh, quầy bar… Món gán riêng được ưu tiên hơn nhóm món."
            actions={
              <Button
                variant="primary"
                onClick={() =>
                  setStationDraft({
                    id: null,
                    name: "",
                    printerId: printers[0]?.id ?? null,
                    backupPrinterId: null,
                    sortOrder: stations.length,
                    active: true,
                    copies: 1,
                    oneItemPerTicket: false,
                    categoryIds: [],
                  })
                }
              >
                + Thêm khu
              </Button>
            }
          />
          <div className="mt-3 flex flex-col gap-2.5 px-5">
            {stations.map((s) => (
              <button
                key={s.id}
                onClick={() =>
                  setStationDraft({
                    id: s.id,
                    name: s.name,
                    printerId: s.printerId,
                    backupPrinterId: s.backupPrinterId,
                    sortOrder: s.sortOrder,
                    active: s.active,
                    copies: s.copies,
                    oneItemPerTicket: s.oneItemPerTicket,
                    categoryIds: s.categoryIds,
                  })
                }
                className="flex items-center gap-3 rounded-xl border border-line px-4 py-3 text-left hover:bg-soft"
              >
                <ChefHat size={20} className="shrink-0 text-brand-700" />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{s.name}</div>
                  <div className="text-xs text-subtle">
                    Máy chính · {printerName(s.printerId)}
                    {s.backupPrinterId ? ` · dự phòng: ${printerName(s.backupPrinterId)}` : ""}
                    {s.copies > 1 ? ` · ${s.copies} bản` : ""}
                    {s.oneItemPerTicket ? " · mỗi món một phiếu" : ""}
                  </div>
                  <div className="mt-0.5 text-xs text-subtle">
                    {s.categoryIds.length
                      ? `Nhóm: ${s.categoryIds.map(catName).join(", ")}`
                      : "Chưa gán nhóm món"}
                    {s.directProductCount ? ` · ${s.directProductCount} món gán riêng` : ""} ·{" "}
                    <b className="text-ink-2">{s.productCount} món</b>
                  </div>
                </div>
                {!s.active ? <Badge>Ngừng dùng</Badge> : null}
              </button>
            ))}
          </div>
        </Card>
        <Card className="pb-5">
          <CardHeader
            title="Máy in"
            description="Máy in nhiệt khổ 80mm hoặc 58mm, nối qua trạm in hoặc máy chủ gửi thẳng trong mạng quán."
            actions={
              <Button
                variant="primary"
                onClick={() => {
                  // Đã có trạm thì mặc định in qua trạm.
                  const a = agentList.find((x) => x.paired);
                  setPrinterDraft({
                    ...NEW_PRINTER,
                    ...(a ? { via: "agent", agentId: a.id } : {}),
                  });
                }}
              >
                + Thêm máy in
              </Button>
            }
          />
          <div className="mt-3 flex flex-col gap-2.5 px-5">
            {printers.map((p) => {
              const used = stations
                .filter((s) => s.printerId === p.id || s.backupPrinterId === p.id)
                .map((s) => (s.printerId === p.id ? s.name : `${s.name} (dự phòng)`));
              return (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center gap-3 rounded-xl border border-line px-4 py-3"
                >
                  <PrinterIcon size={20} className="text-brand-700" />
                  <button
                    className="min-w-0 flex-1 text-left"
                    onClick={() => setPrinterDraft({ ...p })}
                  >
                    <div className="font-semibold">{p.name}</div>
                    <div className="text-xs text-subtle">
                      {whereOf(p)} · khổ {p.paperWidth}mm ·{" "}
                      {p.purposes
                        .map((x) => PURPOSES.find((pp) => pp.value === x)?.label)
                        .filter(Boolean)
                        .join(", ") || "chưa chọn việc"}
                    </div>
                    {used.length ? (
                      <div className="mt-0.5 text-xs text-subtle">Khu: {used.join(", ")}</div>
                    ) : null}
                    {!p.ok && p.error ? (
                      <div className="mt-1 text-xs text-danger-700">{p.error}</div>
                    ) : null}
                  </button>
                  {!p.active ? (
                    <Badge>Ngừng dùng</Badge>
                  ) : !p.ok ? (
                    <Badge tone="red">Lỗi</Badge>
                  ) : p.tested ? (
                    <Badge tone="green">Hoạt động</Badge>
                  ) : (
                    <Badge>Chưa thử</Badge>
                  )}
                  <Button size="sm" onClick={() => testPrint(p)} disabled={!p.active}>
                    In thử
                  </Button>
                </div>
              );
            })}
          </div>
          <Notice tone="gold" className="mx-5 mt-4">
            Nút <strong>In thử</strong> vẫn hoạt động khi quán tắt in phiếu bếp. Dùng để kiểm tra
            dấu tiếng Việt và khổ giấy. Chỉnh nội dung phiếu ở trang{" "}
            <Link className="font-semibold underline" href={link("/quan-ly/mau-in")}>
              Mẫu in
            </Link>
            .
          </Notice>
        </Card>
      </div>

      <Dialog
        open={!!printerDraft}
        onClose={() => setPrinterDraft(null)}
        title={printerDraft?.id ? "Sửa máy in" : "Thêm máy in"}
        description={place}
        footer={
          <>
            <Button onClick={() => setPrinterDraft(null)}>Hủy</Button>
            <Button variant="primary" loading={busy} onClick={savePrinter}>
              Lưu
            </Button>
          </>
        }
      >
        {printerDraft ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Tên máy in" className="sm:col-span-2">
              <Input
                value={printerDraft.name}
                onChange={(e) => setPrinterDraft({ ...printerDraft, name: e.target.value })}
                placeholder="Máy in bếp nóng"
              />
            </Field>
            <Field label="Nối qua" className="sm:col-span-2">
              <Select
                value={printerDraft.agentId ?? ""}
                onChange={(e) =>
                  setPrinterDraft({
                    ...printerDraft,
                    via: e.target.value ? "agent" : "server",
                    agentId: e.target.value || null,
                    windowsName: null,
                    host: "",
                    port: 9100,
                  })
                }
              >
                {agentList.map((a) => (
                  <option key={a.id} value={a.id}>
                    Trạm in {a.name}
                    {a.paired ? "" : " (chưa ghép)"}
                  </option>
                ))}
                {printerDraft.agentId && !draftAgent ? (
                  <option value={printerDraft.agentId}>Trạm in đã gỡ</option>
                ) : null}
                <option value="">Máy chủ gửi thẳng (máy chủ đặt tại quán)</option>
              </Select>
            </Field>
            {draftAgent ? (
              <Field
                label="Máy in trạm tìm thấy"
                className="sm:col-span-2"
                hint="Không thấy máy in thì bấm Tìm máy in ở thẻ Trạm in, hoặc nhập địa chỉ IP"
              >
                <Select
                  value={
                    printerDraft.windowsName
                      ? `windows:${printerDraft.windowsName}`
                      : draftDevice
                        ? `lan:${draftDevice.name}`
                        : ""
                  }
                  onChange={(e) => {
                    const d = draftAgent.devices.find(
                      (x) => `${x.kind}:${x.name}` === e.target.value,
                    );
                    if (d) pickDevice(d);
                    else
                      setPrinterDraft({ ...printerDraft, windowsName: null, host: "", port: 9100 });
                  }}
                >
                  <option value="">Nhập địa chỉ IP</option>
                  {draftAgent.devices.map((d) => (
                    <option key={`${d.kind}:${d.name}`} value={`${d.kind}:${d.name}`}>
                      {d.name}
                      {d.detail ? ` · ${d.detail}` : ""}
                    </option>
                  ))}
                  {printerDraft.windowsName && !draftDevice ? (
                    <option value={`windows:${printerDraft.windowsName}`}>
                      {printerDraft.windowsName} · hiện không thấy
                    </option>
                  ) : null}
                </Select>
              </Field>
            ) : null}
            {!printerDraft.windowsName ? (
              <>
                <Field label="Địa chỉ IP" hint="Ví dụ 192.168.1.50 (cố định trên bộ phát wifi)">
                  <Input
                    value={printerDraft.host}
                    onChange={(e) =>
                      setPrinterDraft({ ...printerDraft, host: e.target.value.trim() })
                    }
                    placeholder="192.168.1.50"
                  />
                </Field>
                <Field label="Cổng">
                  <Input
                    type="number"
                    value={printerDraft.port}
                    onChange={(e) =>
                      setPrinterDraft({ ...printerDraft, port: Number(e.target.value) })
                    }
                  />
                </Field>
              </>
            ) : null}
            <Field label="Khổ giấy">
              <Select
                value={printerDraft.paperWidth}
                onChange={(e) =>
                  setPrinterDraft({
                    ...printerDraft,
                    paperWidth: Number(e.target.value) as 58 | 80,
                  })
                }
              >
                <option value={80}>80mm</option>
                <option value={58}>58mm</option>
              </Select>
            </Field>
            <div className="flex items-end gap-3 pb-1">
              <span className="text-sm font-semibold">Đang dùng</span>
              <Switch
                label="Đang dùng"
                checked={printerDraft.active}
                onChange={(v) => setPrinterDraft({ ...printerDraft, active: v })}
              />
            </div>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <span className="text-[13px] font-semibold text-ink-2">Dùng cho</span>
              <div className="flex flex-wrap gap-4">
                {PURPOSES.map((pp) => (
                  <Checkbox
                    key={pp.value}
                    label={pp.label}
                    checked={printerDraft.purposes.includes(pp.value)}
                    onChange={(v) =>
                      setPrinterDraft({
                        ...printerDraft,
                        purposes: v
                          ? [...printerDraft.purposes, pp.value]
                          : printerDraft.purposes.filter((x) => x !== pp.value),
                      })
                    }
                  />
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={!!stationDraft}
        onClose={() => setStationDraft(null)}
        title={stationDraft?.id ? "Sửa khu chế biến" : "Thêm khu chế biến"}
        description={place}
        footer={
          <>
            <Button onClick={() => setStationDraft(null)}>Hủy</Button>
            <Button variant="primary" loading={busy} onClick={saveStation}>
              Lưu
            </Button>
          </>
        }
      >
        {stationDraft ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Tên khu" className="sm:col-span-2">
              <Input
                value={stationDraft.name}
                onChange={(e) => setStationDraft({ ...stationDraft, name: e.target.value })}
                placeholder="Bếp nóng"
              />
            </Field>
            <Field label="Máy in chính">
              <Select
                value={stationDraft.printerId ?? ""}
                onChange={(e) =>
                  setStationDraft({ ...stationDraft, printerId: e.target.value || null })
                }
              >
                <option value="">Không in</option>
                {printers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Máy in dự phòng" hint="Tự chuyển sang khi máy chính lỗi">
              <Select
                value={stationDraft.backupPrinterId ?? ""}
                onChange={(e) =>
                  setStationDraft({ ...stationDraft, backupPrinterId: e.target.value || null })
                }
              >
                <option value="">Không có</option>
                {printers
                  .filter((p) => p.id !== stationDraft.printerId)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="Số bản mỗi phiếu" hint="Từ 1 đến 5 bản">
              <Select
                value={stationDraft.copies}
                onChange={(e) =>
                  setStationDraft({ ...stationDraft, copies: Number(e.target.value) })
                }
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n} bản
                  </option>
                ))}
              </Select>
            </Field>
            <div className="flex flex-col justify-end gap-3 pb-1">
              <Switch
                checked={stationDraft.oneItemPerTicket}
                onChange={(v) => setStationDraft({ ...stationDraft, oneItemPerTicket: v })}
                text="In riêng từng món một phiếu"
              />
            </div>
            <div className="flex items-center gap-3 sm:col-span-2">
              <Switch
                checked={stationDraft.active}
                onChange={(v) => setStationDraft({ ...stationDraft, active: v })}
                text="Đang dùng"
              />
            </div>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <span className="text-[13px] font-semibold text-ink-2">Nhóm món về khu này</span>
              <span className="text-xs text-subtle">
                Nhóm con theo khu của nhóm cha nếu không gán riêng. Món gán khu riêng ở trang Món
                vẫn giữ khu của món.
              </span>
              <div className="flex max-h-[260px] flex-col gap-1.5 overflow-y-auto rounded-xl border border-line p-3">
                {tree.length === 0 ? (
                  <span className="text-sm text-subtle">Chưa có nhóm món</span>
                ) : (
                  tree.map((c) => {
                    const checked = stationDraft.categoryIds.includes(c.id);
                    const other =
                      !checked && c.stationId && c.stationId !== stationDraft.id
                        ? stationName(c.stationId)
                        : null;
                    return (
                      <div
                        key={c.id}
                        className="flex items-center gap-2"
                        style={{ paddingLeft: c.depth * 20 }}
                      >
                        <Checkbox
                          checked={checked}
                          onChange={(v) => toggleCategory(c.id, v)}
                          label={`${c.name}${c.active ? "" : " (ngừng)"}`}
                        />
                        {other ? (
                          <span className="text-xs text-subtle">· đang ở {other}</span>
                        ) : null}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
