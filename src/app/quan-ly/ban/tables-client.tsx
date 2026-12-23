"use client";
import { useConfirm } from "@/components/ui/confirm";

import { useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Download, Upload, Users } from "lucide-react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Empty } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Switch } from "@/components/ui/field";
import { Pills } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi, useBranchDownload, useBranchScope } from "@/lib/client/branch-scope";
import { cn } from "@/lib/cn";

interface Area {
  id: string;
  name: string;
  active: boolean;
  sortOrder: number;
  tableCount: number;
}
interface Table {
  id: string;
  name: string;
  areaId: string;
  seats: number;
  active: boolean;
  sortOrder: number;
  inUse: boolean;
}

// Khu vực và bàn (1A.2.2 đến 1A.2.4). Sơ đồ ở thu ngân là dạng lưới theo thứ tự ở đây.
export function TablesClient(props: { areas: Area[]; tables: Table[] }) {
  const ask = useConfirm();
  const apiFetch = useBranchApi();
  const downloadFile = useBranchDownload();
  const { place } = useBranchScope();
  const [areas, setAreas] = useState(props.areas);
  const [tables, setTables] = useState(props.tables);
  const [areaId, setAreaId] = useState(props.areas[0]?.id ?? "");
  const [area, setArea] = useState<{ id?: string; name: string; active: boolean } | null>(null);
  const [table, setTable] = useState<{
    id?: string;
    name: string;
    areaId: string;
    seats: number;
    active: boolean;
  } | null>(null);
  const [bulk, setBulk] = useState<{
    prefix: string;
    start: number;
    count: number;
    seats: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function reload() {
    const r = await apiFetch<{ areas: Area[]; tables: Table[] }>("/api/admin/tables");
    setAreas(r.areas);
    setTables(r.tables);
    if (!r.areas.some((a) => a.id === areaId)) setAreaId(r.areas[0]?.id ?? "");
  }

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      await reload();
      return true;
    } catch (e) {
      toast.error("Chưa lưu được", errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function move(t: Table, dir: -1 | 1) {
    const list = tables.filter((x) => x.areaId === t.areaId);
    const i = list.findIndex((x) => x.id === t.id);
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    const ids = list.map((x) => x.id);
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await run(
      () => apiFetch("/api/admin/tables/reorder", { method: "PUT", body: { kind: "table", ids } }),
      "Đã đổi thứ tự",
    );
  }

  async function importFile(file: File | undefined) {
    if (!file) return;
    const form = new FormData();
    form.append("file", file);
    try {
      const r = await apiFetch<{ imported: number; errors: { row: number; message: string }[] }>(
        "/api/admin/tables/import",
        { body: form },
      );
      if (r.errors.length)
        toast.error(
          `File có ${r.errors.length} lỗi, chưa nhập bàn nào`,
          r.errors
            .slice(0, 3)
            .map((e) => `Dòng ${e.row}: ${e.message}`)
            .join("; "),
        );
      else toast.success(`Đã nhập ${r.imported} bàn`);
      await reload();
    } catch (e) {
      toast.error("Không nhập được", errorMessage(e));
    }
  }

  const current = areas.find((a) => a.id === areaId);
  const list = tables.filter((t) => t.areaId === areaId);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Quán", "Khu vực, bàn"]}
        title="Khu vực, bàn"
        description={`${areas.length} khu vực · ${tables.filter((t) => t.active).length} bàn đang dùng`}
        actions={
          <>
            <Button variant="outline" onClick={() => fileRef.current?.click()}>
              <Upload size={16} /> Nhập Excel
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                downloadFile("/api/admin/tables/export", "ban.xlsx").catch((e) =>
                  toast.error("Không xuất được", errorMessage(e)),
                )
              }
            >
              <Download size={16} /> Xuất Excel
            </Button>
            <Button variant="primary" onClick={() => setArea({ name: "", active: true })}>
              + Thêm khu vực
            </Button>
            <input
              ref={fileRef}
              type="file"
              hidden
              accept=".xlsx"
              onChange={(e) => void importFile(e.target.files?.[0])}
            />
          </>
        }
      />
      {areas.length === 0 ? (
        <Card className="p-5">
          <Empty title="Chưa có khu vực">
            Thêm khu vực (ví dụ Tầng 1, Sân vườn, Phòng VIP) rồi thêm bàn.
          </Empty>
        </Card>
      ) : (
        <Card className="pb-5">
          <CardHeader
            title={
              <Pills
                value={areaId}
                onChange={setAreaId}
                items={areas.map((a) => ({
                  value: a.id,
                  label: a.active ? a.name : `${a.name} (ngừng)`,
                  count: a.tableCount,
                }))}
              />
            }
            actions={
              current ? (
                <>
                  <Button
                    variant="ghost"
                    onClick={() =>
                      setArea({ id: current.id, name: current.name, active: current.active })
                    }
                  >
                    Sửa khu vực
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() =>
                      setBulk({ prefix: "Bàn ", start: tables.length + 1, count: 10, seats: 4 })
                    }
                  >
                    Thêm hàng loạt
                  </Button>
                  <Button
                    variant="primary"
                    onClick={() => setTable({ name: "", areaId, seats: 4, active: true })}
                  >
                    + Thêm bàn
                  </Button>
                </>
              ) : null
            }
          />
          <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3 px-5">
            {list.map((t) => (
              <div
                key={t.id}
                className={cn(
                  "group relative flex aspect-[4/3] flex-col items-center justify-center gap-1 rounded-card border bg-white",
                  t.active ? "border-line" : "border-dashed border-line-2 opacity-60",
                )}
              >
                <button
                  className="absolute inset-0"
                  aria-label={`Sửa ${t.name}`}
                  onClick={() => setTable({ ...t })}
                />
                <span className="text-lg font-bold">{t.name}</span>
                <span className="flex items-center gap-1 text-xs text-subtle">
                  <Users size={12} /> {t.seats} chỗ
                </span>
                {t.inUse ? (
                  <Badge tone="green">Đang có khách</Badge>
                ) : !t.active ? (
                  <Badge tone="gray">Ngừng</Badge>
                ) : null}
                <div className="absolute right-1.5 bottom-1.5 z-10 hidden gap-1 group-hover:flex">
                  <button
                    aria-label="Lên trước"
                    className="rounded-[6px] bg-sunk p-1"
                    onClick={() => void move(t, -1)}
                  >
                    <ArrowLeft size={12} />
                  </button>
                  <button
                    aria-label="Ra sau"
                    className="rounded-[6px] bg-sunk p-1"
                    onClick={() => void move(t, 1)}
                  >
                    <ArrowRight size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
          {list.length === 0 ? <Empty title="Khu vực này chưa có bàn" /> : null}
        </Card>
      )}

      <Dialog
        open={!!area}
        onClose={() => setArea(null)}
        title={area?.id ? "Sửa khu vực" : "Thêm khu vực"}
        description={place}
        footer={
          <Button
            variant="primary"
            loading={busy}
            onClick={async () => {
              if (!area) return;
              const ok = await run(
                () =>
                  apiFetch(
                    area.id ? `/api/admin/tables/areas/${area.id}` : "/api/admin/tables/areas",
                    {
                      method: area.id ? "PUT" : "POST",
                      body: { name: area.name, active: area.active },
                    },
                  ),
                "Đã lưu khu vực",
              );
              if (ok) setArea(null);
            }}
          >
            Lưu
          </Button>
        }
      >
        {area ? (
          <div className="flex flex-col gap-4">
            <Field label="Tên khu vực" required>
              <Input
                data-autofocus
                value={area.name}
                onChange={(e) => setArea({ ...area, name: e.target.value })}
                placeholder="Ví dụ: Tầng 1"
              />
            </Field>
            <Switch
              checked={area.active}
              onChange={(v) => setArea({ ...area, active: v })}
              text="Đang dùng"
            />
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={!!table}
        onClose={() => setTable(null)}
        title={table?.id ? `Sửa ${table.name}` : "Thêm bàn"}
        description={place}
        footer={
          <>
            {table?.id ? (
              <Button
                variant="ghost"
                onClick={async () => {
                  if (
                    !table?.id ||
                    !(await ask({
                      title: "Xóa bàn?",
                      message: `Bạn đang xóa ${table.name}. Bàn đã có đơn hàng chỉ có thể ngừng sử dụng.`,
                      action: "Xóa bàn",
                      danger: true,
                    }))
                  )
                    return;
                  if (
                    await run(
                      () => apiFetch(`/api/admin/tables/items/${table.id}`, { method: "DELETE" }),
                      "Đã xóa bàn",
                    )
                  )
                    setTable(null);
                }}
              >
                Xóa bàn
              </Button>
            ) : null}
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                if (!table) return;
                const body = {
                  name: table.name,
                  areaId: table.areaId,
                  seats: table.seats,
                  active: table.active,
                };
                const ok = await run(
                  () =>
                    apiFetch(
                      table.id ? `/api/admin/tables/items/${table.id}` : "/api/admin/tables/items",
                      { method: table.id ? "PUT" : "POST", body },
                    ),
                  "Đã lưu bàn",
                );
                if (ok) setTable(null);
              }}
            >
              Lưu
            </Button>
          </>
        }
      >
        {table ? (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-[1fr_120px] gap-3">
              <Field label="Tên bàn" required>
                <Input
                  data-autofocus
                  value={table.name}
                  onChange={(e) => setTable({ ...table, name: e.target.value })}
                  placeholder="Ví dụ: Bàn 5"
                />
              </Field>
              <Field label="Số ghế">
                <Input
                  inputMode="numeric"
                  value={String(table.seats)}
                  onChange={(e) =>
                    setTable({ ...table, seats: Number(e.target.value.replace(/\D/g, "")) || 1 })
                  }
                />
              </Field>
            </div>
            <Field label="Khu vực">
              <Select
                value={table.areaId}
                onChange={(e) => setTable({ ...table, areaId: e.target.value })}
              >
                {areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Switch
              checked={table.active}
              onChange={(v) => setTable({ ...table, active: v })}
              text="Đang dùng"
            />
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={!!bulk}
        onClose={() => setBulk(null)}
        title={`Thêm bàn hàng loạt vào ${current?.name ?? ""}`}
        description={place}
        footer={
          <Button
            variant="primary"
            loading={busy}
            onClick={async () => {
              if (!bulk) return;
              if (
                await run(
                  () => apiFetch("/api/admin/tables/bulk", { body: { areaId, ...bulk } }),
                  `Đã thêm ${bulk.count} bàn`,
                )
              )
                setBulk(null);
            }}
          >
            Thêm {bulk?.count ?? 0} bàn
          </Button>
        }
      >
        {bulk ? (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Tên bắt đầu bằng">
                <Input
                  value={bulk.prefix}
                  onChange={(e) => setBulk({ ...bulk, prefix: e.target.value })}
                />
              </Field>
              <Field label="Số bắt đầu">
                <Input
                  inputMode="numeric"
                  value={String(bulk.start)}
                  onChange={(e) =>
                    setBulk({ ...bulk, start: Number(e.target.value.replace(/\D/g, "")) || 0 })
                  }
                />
              </Field>
              <Field label="Số bàn">
                <Input
                  inputMode="numeric"
                  value={String(bulk.count)}
                  onChange={(e) =>
                    setBulk({
                      ...bulk,
                      count: Math.min(200, Number(e.target.value.replace(/\D/g, "")) || 1),
                    })
                  }
                />
              </Field>
              <Field label="Số ghế mỗi bàn">
                <Input
                  inputMode="numeric"
                  value={String(bulk.seats)}
                  onChange={(e) =>
                    setBulk({ ...bulk, seats: Number(e.target.value.replace(/\D/g, "")) || 1 })
                  }
                />
              </Field>
            </div>
            <p className="text-sm text-subtle">
              Sẽ tạo: {`${bulk.prefix}${bulk.start}`.trim()} đến{" "}
              {`${bulk.prefix}${bulk.start + bulk.count - 1}`.trim()}
            </p>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
