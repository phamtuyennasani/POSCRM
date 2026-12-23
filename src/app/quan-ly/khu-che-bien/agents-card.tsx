"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Download, MonitorCheck, MonitorOff, MonitorSmartphone } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Notice } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { formatDateTime, formatTime } from "@/lib/format";
import type { AgentList } from "@/modules/printing/agents";

export type Agent = AgentList["agents"][number];
export type AgentDevice = Agent["devices"][number];

const PLATFORMS = [
  { id: "windows", name: "Windows", short: "Bản Windows" },
  { id: "mac", name: "Mac chip Apple", short: "Bản Mac" },
] as const;
/** Trạm in ghi thêm vào cuối mô tả khi máy in đang tắt (spool.rs và cups.rs trong apps/tram-in/src). */
const OFF = " · đang tắt";
const downloadLink =
  "inline-flex h-10 items-center gap-2 rounded-ctl border border-line-2 bg-white px-4 text-sm font-semibold hover:bg-sunk";

/** Địa chỉ gõ vào Trạm in: đúng địa chỉ trang này đang mở. */
function useShopAddress() {
  return useSyncExternalStore(
    () => () => {},
    () => window.location.origin.replace(/^https:\/\//, ""),
    () => "",
  );
}

/** Nút tải bộ cài cho từng loại máy đã đóng gói; chưa có bản nào thì không hiện gì. */
function Installers({ sizes, detail }: { sizes: AgentList["installers"]; detail?: boolean }) {
  return PLATFORMS.map(({ id, name, short }) => {
    const size = sizes[id];
    if (!size) return null;
    return (
      <a
        key={id}
        href={`/api/admin/print-agents/bo-cai?may=${id}`}
        download
        className={downloadLink}
        aria-label={`Tải bộ cài cho ${name}`}
      >
        <Download size={16} aria-hidden />
        {detail ? `Tải cho ${name} (${(size / 1048576).toFixed(1).replace(".", ",")} MB)` : short}
      </a>
    );
  });
}

// Trạm in của chi nhánh (8B.7): ghép, xem trạng thái, máy in tìm thấy, đổi tên, đổi máy tính, gỡ.
export function AgentsCard({
  data,
  error,
  reload,
  canSettings,
  declared,
  onAddPrinter,
}: {
  data: AgentList | null;
  error: string | null;
  reload: () => void;
  canSettings: boolean;
  /** Máy in này đã khai báo ở danh sách máy in chưa. */
  declared: (agentId: string, d: AgentDevice) => boolean;
  onAddPrinter: (agent: Agent, d: AgentDevice) => void;
}) {
  const [naming, setNaming] = useState<{
    id: string | null;
    name: string;
    branchId?: string;
  } | null>(null);
  const [pairing, setPairing] = useState<{ id: string; code: string; expiresAt: string } | null>(
    null,
  );
  const [removing, setRemoving] = useState<Agent | null>(null);
  const [busy, setBusy] = useState(false);
  const address = useShopAddress();
  const agents = [...(data?.agents ?? []), ...(data?.others ?? [])];
  const branches = data?.branches ?? [];
  const isAway = (a: Agent) => a.branch.id !== data?.branchId;
  const hasInstaller = PLATFORMS.some((p) => data?.installers[p.id]);
  const target = pairing ? agents.find((a) => a.id === pairing.id) : null;
  // Mã đã được dùng: trạm vừa ghép xong.
  const done = !!target && target.paired && !target.codeExpiresAt;

  // Trang chỉ nghe được tin của chi nhánh đang làm việc, trạm nơi khác thì phải hỏi lại.
  const wait = !data?.others.length ? 0 : target && isAway(target) && !done ? 3_000 : 15_000;
  useEffect(() => {
    if (!wait) return;
    const timer = setInterval(reload, wait);
    return () => clearInterval(timer);
  }, [wait, reload]);

  async function run(work: () => Promise<void>, failed: string) {
    setBusy(true);
    try {
      await work();
    } catch (e) {
      toast.error(failed, errorMessage(e));
    } finally {
      setBusy(false);
      reload();
    }
  }
  const saveName = () =>
    run(async () => {
      if (!naming) return;
      if (naming.id)
        await apiFetch(`/api/admin/print-agents/${naming.id}`, {
          method: "PUT",
          body: { name: naming.name },
        });
      else
        setPairing(
          await apiFetch("/api/admin/print-agents", {
            body: { name: naming.name, branchId: naming.branchId },
          }),
        );
      setNaming(null);
    }, "Chưa lưu được trạm in");
  const newCode = (a: Agent) =>
    run(
      async () =>
        setPairing(await apiFetch(`/api/admin/print-agents/${a.id}`, { body: { action: "code" } })),
      "Chưa lấy được mã",
    );
  const scan = (a: Agent) =>
    run(async () => {
      await apiFetch(`/api/admin/print-agents/${a.id}`, { body: { action: "scan" } });
    }, "Chưa tìm được máy in");
  const remove = () =>
    run(async () => {
      if (!removing) return;
      await apiFetch(`/api/admin/print-agents/${removing.id}`, { method: "DELETE" });
      toast.success(`Đã gỡ trạm ${removing.name}`);
      setRemoving(null);
    }, "Chưa gỡ được trạm in");

  return (
    <section data-testid="tram-in" aria-label="Trạm in">
      <Card className="pb-5">
        <CardHeader
          title="Trạm in"
          description="Chương trình trên máy tính Windows hoặc Mac ở chi nhánh, nhận phiếu qua internet rồi in ra máy LAN hoặc USB."
          actions={
            canSettings ? (
              <div className="flex flex-wrap gap-2">
                {data ? <Installers sizes={data.installers} /> : null}
                <Button
                  variant="primary"
                  onClick={() => setNaming({ id: null, name: "", branchId: data?.branchId })}
                >
                  + Thêm trạm in
                </Button>
              </div>
            ) : null
          }
        />
        {error && !data ? (
          <p role="alert" className="mt-3 px-5 text-sm text-danger-700">
            {error}
          </p>
        ) : null}
        {data && !data.agents.length ? (
          <Notice className="mx-5 mt-3">
            {data.others.length ? "Chi nhánh đang làm việc chưa có trạm in." : "Chưa có trạm in."}{" "}
            Khi phần mềm chạy trên internet, máy chủ không thấy được máy in trong quán, nên mỗi chi
            nhánh cần một máy tính Windows hoặc Mac chạy Trạm in để in phiếu bếp và mở két.
          </Notice>
        ) : null}
        {agents.length ? (
          <ul className="mt-3 flex flex-col gap-2.5 px-5">
            {agents.map((a) => {
              const fresh = a.devices.filter((d) => !declared(a.id, d));
              const Icon = !a.paired ? MonitorSmartphone : a.online ? MonitorCheck : MonitorOff;
              return (
                <li key={a.id} className="rounded-[12px] border border-line px-4 py-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <Icon
                      size={20}
                      aria-hidden
                      className={a.paired && !a.online ? "text-danger-700" : "text-brand-700"}
                    />
                    <div className="min-w-0 flex-1 basis-52">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-semibold">{a.name}</span>
                        <Badge tone={!a.paired ? "amber" : a.online ? "green" : "red"}>
                          {!a.paired ? "Chưa ghép" : a.online ? "Đang nối" : "Mất kết nối"}
                        </Badge>
                      </div>
                      <div className="mt-0.5 text-xs text-subtle">
                        {branches.length > 1 ? (
                          <b className="font-semibold text-ink-2">{a.branch.name} · </b>
                        ) : null}
                        {a.paired
                          ? [
                              a.computer,
                              `${a.printerCount} máy in`,
                              a.version && `bản ${a.version}`,
                              a.outdated && "sẽ tự cập nhật khi rảnh",
                              !a.online &&
                                a.lastSeenAt &&
                                `liên lạc gần nhất ${formatDateTime(a.lastSeenAt)}`,
                            ]
                              .filter(Boolean)
                              .join(" · ")
                          : a.codeExpiresAt
                            ? `Chờ nhập mã, hết hạn lúc ${formatTime(a.codeExpiresAt)}`
                            : "Mã ghép đã hết hạn, lấy mã mới"}
                      </div>
                    </div>
                    {canSettings ? (
                      <div className="flex flex-wrap gap-2">
                        {a.online ? (
                          <Button size="sm" loading={a.scanning} onClick={() => void scan(a)}>
                            Tìm máy in
                          </Button>
                        ) : null}
                        <Button size="sm" disabled={busy} onClick={() => void newCode(a)}>
                          {a.paired ? "Đổi máy tính" : "Lấy mã mới"}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setNaming({ id: a.id, name: a.name })}
                        >
                          Đổi tên
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setRemoving(a)}>
                          Gỡ
                        </Button>
                      </div>
                    ) : null}
                  </div>
                  {isAway(a) ? (
                    a.paired && !a.printerCount ? (
                      <p className="mt-2 text-xs text-subtle">
                        {a.devices.length
                          ? `Tìm thấy ${a.devices.length} máy in. `
                          : "Chưa tìm thấy máy in nào. "}
                        Bấm Đổi ở cuối menu bên trái, sang {a.branch.name} để khai báo máy in.
                      </p>
                    ) : null
                  ) : a.paired && fresh.length ? (
                    <div className="mt-3 border-t border-line pt-3">
                      <div className="text-[13px] font-semibold text-ink-2">
                        Máy in tìm thấy, chưa khai báo
                      </div>
                      <ul className="mt-1 divide-y divide-line-soft">
                        {fresh.map((d) => {
                          const off = d.detail.endsWith(OFF);
                          return (
                            <li
                              key={`${d.kind}:${d.name}`}
                              className="flex flex-wrap items-center gap-3 py-2"
                            >
                              <div className="min-w-0 flex-1 basis-52 text-sm">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                  <span className="font-medium wrap-anywhere">{d.name}</span>
                                  {off ? <Badge tone="amber">Đang tắt</Badge> : null}
                                </div>
                                <div className="text-xs text-subtle">
                                  {off ? d.detail.slice(0, -OFF.length) : d.detail}
                                </div>
                              </div>
                              <Button size="sm" onClick={() => onAddPrinter(a, d)}>
                                Dùng máy này
                              </Button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : a.paired && a.online && a.scannedAt && !a.devices.length && !a.scanning ? (
                    <p className="mt-2 text-xs text-subtle">
                      Chưa tìm thấy máy in nào. Bật máy in, cắm dây rồi bấm Tìm máy in.
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}

        <Dialog
          open={!!naming}
          onClose={() => setNaming(null)}
          size="sm"
          title={naming?.id ? "Đổi tên trạm in" : "Thêm trạm in"}
          footer={
            <>
              <Button onClick={() => setNaming(null)}>Hủy</Button>
              <Button variant="primary" loading={busy} onClick={() => void saveName()}>
                {naming?.id ? "Lưu" : "Lấy mã ghép"}
              </Button>
            </>
          }
        >
          {naming ? (
            <div className="flex flex-col gap-4">
              {!naming.id && branches.length ? (
                <Field label="Chi nhánh" hint="Trạm chỉ in phiếu của chi nhánh này">
                  <Select
                    value={naming.branchId ?? data?.branchId}
                    onChange={(e) => setNaming({ ...naming, branchId: e.target.value })}
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : null}
              <Field label="Tên trạm" hint="Đặt theo chỗ để máy tính, ví dụ Quầy thu ngân">
                <Input
                  autoFocus
                  value={naming.name}
                  placeholder="Quầy thu ngân"
                  onChange={(e) => setNaming({ ...naming, name: e.target.value })}
                />
              </Field>
            </div>
          ) : null}
        </Dialog>

        <Dialog
          open={!!pairing}
          onClose={() => setPairing(null)}
          title={done ? "Đã ghép xong" : "Ghép trạm in"}
          description={target && !done ? `Trạm ${target.name} · ${target.branch.name}` : undefined}
          footer={
            <Button variant={done ? "primary" : "outline"} onClick={() => setPairing(null)}>
              {done ? "Xong" : "Đóng"}
            </Button>
          }
        >
          {pairing && done ? (
            <p role="status">
              Trạm <b>{target.name}</b> của <b>{target.branch.name}</b> đã nối từ máy{" "}
              {target.computer ?? "tính ở quán"}. Bước tiếp theo:{" "}
              {isAway(target)
                ? `bấm Đổi ở cuối menu bên trái, sang ${target.branch.name} rồi chọn máy in trạm vừa tìm thấy.`
                : "chọn máy in trạm vừa tìm thấy."}
            </p>
          ) : pairing ? (
            <ol className="flex list-decimal flex-col gap-4 pl-5 text-sm">
              <li>
                Trên máy tính ở quán, tải bộ cài Trạm in rồi mở. Máy hỏi quyền thì đồng ý.
                {data && hasInstaller ? (
                  <>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Installers sizes={data.installers} detail />
                    </div>
                    {data.installers.mac ? (
                      <p className="mt-2 text-subtle">
                        Máy Mac chặn lần mở đầu tiên: vào Cài đặt hệ thống, Quyền riêng tư & Bảo
                        mật, kéo xuống cuối rồi bấm Vẫn mở.
                      </p>
                    ) : null}
                  </>
                ) : (
                  <div className="mt-2 text-warn-900">
                    Máy chủ chưa có bộ cài. Người cài đặt phần mềm cần đóng gói Trạm in trước.
                  </div>
                )}
              </li>
              <li>
                Nhập địa chỉ của quán: <b className="break-all">{address}</b>
              </li>
              <li>
                Nhập mã ghép, dùng một lần, hết hạn lúc {formatTime(pairing.expiresAt)}:
                <div
                  data-testid="ma-ghep"
                  className="num mt-2 text-[32px] leading-tight font-bold tracking-[0.14em] text-brand-800"
                >
                  {pairing.code}
                </div>
              </li>
            </ol>
          ) : null}
        </Dialog>

        <Dialog
          open={!!removing}
          onClose={() => setRemoving(null)}
          size="sm"
          title={`Gỡ trạm ${removing?.name ?? ""}?`}
          description={
            removing?.printerCount
              ? `${removing.printerCount} máy in của trạm này ngừng in cho tới khi được chuyển sang trạm khác.`
              : "Máy tính đó ngừng nhận phiếu ngay. Muốn dùng lại phải ghép mã mới."
          }
          footer={
            <>
              <Button onClick={() => setRemoving(null)}>Giữ lại</Button>
              <Button variant="danger" loading={busy} onClick={() => void remove()}>
                Gỡ trạm
              </Button>
            </>
          }
        />
      </Card>
    </section>
  );
}
