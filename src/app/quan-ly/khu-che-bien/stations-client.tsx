"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Printer as PrinterIcon, ChefHat } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Notice } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox, Field, Input, Select, Switch } from "@/components/ui/field";
import { Dialog } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { useServerEvents } from "@/lib/client/events";

interface PrinterRow {
  id: string;
  name: string;
  host: string;
  port: number;
  paperWidth: 58 | 80;
  purposes: string[];
  active: boolean;
  lastStatus: string | null;
  lastError: string | null;
}
interface StationRow {
  id: string;
  name: string;
  printerId: string | null;
  backupPrinterId: string | null;
  sortOrder: number;
  active: boolean;
}

const PURPOSES = [
  { value: "receipt", label: "Hóa đơn, tạm tính" },
  { value: "kitchen", label: "Phiếu bếp" },
  { value: "label", label: "Tem dán ly" },
];

export function StationsClient({
  printers,
  stations,
}: {
  printers: PrinterRow[];
  stations: StationRow[];
}) {
  const router = useRouter();
  const [printerDraft, setPrinterDraft] = useState<
    (Omit<PrinterRow, "id" | "lastStatus" | "lastError"> & { id: string | null }) | null
  >(null);
  const [stationDraft, setStationDraft] = useState<
    (Omit<StationRow, "id"> & { id: string | null }) | null
  >(null);
  const [busy, setBusy] = useState(false);
  useServerEvents(["printer.status"], () => router.refresh());

  const printerName = (id: string | null) => printers.find((p) => p.id === id)?.name ?? "Chưa gán";

  async function savePrinter() {
    if (!printerDraft) return;
    setBusy(true);
    try {
      const { id, ...body } = printerDraft;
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

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Quán", "Khu chế biến, máy in"]}
        title="Khu chế biến, máy in"
        description="Món về khu nào thì phiếu bếp in ra máy in của khu đó; máy chính lỗi thì tự chuyển máy dự phòng."
      />
      <div className="grid gap-5 xl:grid-cols-2">
        <Card className="pb-5">
          <CardHeader
            title="Khu chế biến"
            description="Bếp nóng, bếp lạnh, quầy bar…"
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
                onClick={() => setStationDraft({ ...s })}
                className="flex items-center gap-3 rounded-[12px] border border-line px-4 py-3 text-left hover:bg-soft"
              >
                <ChefHat size={20} className="text-brand-700" />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{s.name}</div>
                  <div className="text-xs text-subtle">
                    In ra: {printerName(s.printerId)}
                    {s.backupPrinterId ? ` · dự phòng: ${printerName(s.backupPrinterId)}` : ""}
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
            description="Máy in nhiệt nối mạng (cổng 9100). Ghi địa chỉ là file để in ra ảnh khi chưa có máy in thật."
            actions={
              <Button
                variant="primary"
                onClick={() =>
                  setPrinterDraft({
                    id: null,
                    name: "",
                    host: "",
                    port: 9100,
                    paperWidth: 80,
                    purposes: ["kitchen"],
                    active: true,
                  })
                }
              >
                + Thêm máy in
              </Button>
            }
          />
          <div className="mt-3 flex flex-col gap-2.5 px-5">
            {printers.map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center gap-3 rounded-[12px] border border-line px-4 py-3"
              >
                <PrinterIcon size={20} className="text-brand-700" />
                <button
                  className="min-w-0 flex-1 text-left"
                  onClick={() => setPrinterDraft({ ...p })}
                >
                  <div className="font-semibold">{p.name}</div>
                  <div className="text-xs text-subtle">
                    {p.host === "file" ? "In ra file ảnh" : `${p.host}:${p.port}`} · khổ{" "}
                    {p.paperWidth}mm ·{" "}
                    {p.purposes
                      .map((x) => PURPOSES.find((pp) => pp.value === x)?.label)
                      .filter(Boolean)
                      .join(", ") || "chưa chọn việc"}
                  </div>
                  {p.lastStatus === "error" && p.lastError ? (
                    <div className="mt-1 text-xs text-danger-700">{p.lastError}</div>
                  ) : null}
                </button>
                {p.lastStatus === "ok" ? (
                  <Badge tone="green">Hoạt động</Badge>
                ) : p.lastStatus === "error" ? (
                  <Badge tone="red">Lỗi</Badge>
                ) : (
                  <Badge>Chưa thử</Badge>
                )}
                <Button size="sm" onClick={() => testPrint(p)} disabled={!p.active}>
                  In thử
                </Button>
              </div>
            ))}
          </div>
          <Notice tone="gold" className="mx-5 mt-4">
            Chưa có thông tin máy in thật của quán (mục C0.2 trong kế hoạch). Khi có, thêm máy in
            với địa chỉ IP rồi bấm In thử để kiểm tra dấu tiếng Việt và khổ giấy.
          </Notice>
        </Card>
      </div>

      <Dialog
        open={!!printerDraft}
        onClose={() => setPrinterDraft(null)}
        title={printerDraft?.id ? "Sửa máy in" : "Thêm máy in"}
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
            <Field label="Địa chỉ IP" hint="Ví dụ 192.168.1.50 (cố định trên bộ phát wifi)">
              <Input
                value={printerDraft.host}
                onChange={(e) => setPrinterDraft({ ...printerDraft, host: e.target.value.trim() })}
                placeholder="192.168.1.50"
              />
            </Field>
            <Field label="Cổng">
              <Input
                type="number"
                value={printerDraft.port}
                onChange={(e) => setPrinterDraft({ ...printerDraft, port: Number(e.target.value) })}
              />
            </Field>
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
                {printers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="flex items-center gap-3">
              <span className="text-sm font-semibold">Đang dùng</span>
              <Switch
                checked={stationDraft.active}
                onChange={(v) => setStationDraft({ ...stationDraft, active: v })}
              />
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
