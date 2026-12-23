"use client";

import { useState } from "react";
import { MonitorSmartphone, Smartphone } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi } from "@/lib/client/branch-scope";
import { useApi } from "@/lib/client/use-api";
import { formatDateTime } from "@/lib/format";
import type { DeviceList } from "@/modules/auth/devices";

export const DEVICE_EVENTS = ["device.request", "device.changed"];
type Device = DeviceList["devices"][number];

// Duyệt máy (8A.3): dùng ở trang Quản lý và trong Điều hành ca của màn thu ngân.
export function DeviceApprovals() {
  // Ở trang Quản lý lệnh duyệt phải ghi rõ chi nhánh; ở màn thu ngân thì vẫn theo chi nhánh đăng nhập
  const apiFetch = useBranchApi();
  const { data, error, reload } = useApi<DeviceList>("/api/devices", DEVICE_EVENTS);
  const [busy, setBusy] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<Device | null>(null);

  async function decide(d: Device, approve: boolean) {
    setBusy(d.id);
    try {
      await apiFetch(`/api/devices/${d.id}`, { body: { approve } });
      toast.success(
        approve ? `Đã duyệt máy ${d.code}` : d.waiting ? "Đã từ chối máy" : "Đã thu hồi máy",
      );
      setRevoking(null);
    } catch (e) {
      toast.error("Chưa thực hiện được", errorMessage(e));
    } finally {
      setBusy(null);
      reload();
    }
  }

  if (error && !data) return <p role="alert">{error}</p>;
  if (!data) return <p role="status">Đang tải danh sách máy…</p>;
  const waiting = data.devices.filter((d) => d.waiting);
  const active = data.devices.filter((d) => !d.waiting);
  const row = (d: Device) => (
    <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      {d.kind === "app" ? (
        <Smartphone size={20} className="shrink-0 text-brand-700" aria-hidden />
      ) : (
        <MonitorSmartphone size={20} className="shrink-0 text-brand-700" aria-hidden />
      )}
      <div className="min-w-0 flex-1 basis-52">
        <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
          {d.name}
          {d.current && <Badge tone="green">Máy này</Badge>}
        </div>
        <p className="text-[13px] text-subtle">
          {d.userName}
          {d.branchName ? ` · ${d.branchName}` : ""} ·{" "}
          {d.waiting
            ? `xin duyệt ${formatDateTime(d.requestedAt)}`
            : d.lastSeenAt
              ? `dùng gần nhất ${formatDateTime(d.lastSeenAt)}`
              : `${d.decidedBy ?? "Quản lý"} đã duyệt, chưa đăng nhập`}
        </p>
      </div>
      {d.waiting && (
        <span className="num text-[22px] font-bold tracking-wider" aria-label={`Mã máy ${d.code}`}>
          {d.code.slice(0, 3)} {d.code.slice(3)}
        </span>
      )}
      <div className="flex gap-2">
        {d.waiting ? (
          <>
            <Button disabled={!!busy} onClick={() => void decide(d, false)}>
              Từ chối
            </Button>
            <Button
              variant="primary"
              loading={busy === d.id}
              disabled={!!busy}
              onClick={() => void decide(d, true)}
            >
              Duyệt
            </Button>
          </>
        ) : (
          <Button disabled={!!busy} onClick={() => setRevoking(d)}>
            Thu hồi
          </Button>
        )}
      </div>
    </li>
  );
  return (
    <div className="space-y-5">
      <section>
        <h3 className="text-sm font-bold">Máy chờ duyệt</h3>
        <p className="mt-1 text-[13px] text-subtle">
          Đối chiếu mã với màn hình của người đang cầm máy. Không trùng mã thì bấm Từ chối.
        </p>
        {waiting.length ? (
          <ul className="mt-1 divide-y divide-line">{waiting.map(row)}</ul>
        ) : (
          <p className="mt-3 text-sm text-muted">Không có máy nào đang chờ.</p>
        )}
      </section>
      <section>
        <h3 className="text-sm font-bold">Máy đang dùng ({active.length})</h3>
        <p className="mt-1 text-[13px] text-subtle">
          Mất điện thoại hoặc nhân viên nghỉ việc thì bấm Thu hồi. Máy đó bị đăng xuất ngay.
        </p>
        {active.length ? (
          <ul className="mt-1 divide-y divide-line">{active.map(row)}</ul>
        ) : (
          <Empty title="Chưa duyệt máy nào" />
        )}
      </section>
      <Dialog
        open={!!revoking}
        onClose={() => setRevoking(null)}
        size="sm"
        title={`Thu hồi ${revoking?.name ?? "máy"}?`}
        description={
          revoking?.current
            ? "Đây là máy bạn đang dùng. Bạn sẽ bị đăng xuất ngay."
            : `${revoking?.userName ?? "Người dùng"} bị đăng xuất khỏi máy này. Muốn dùng lại phải xin duyệt.`
        }
        footer={
          <>
            <Button onClick={() => setRevoking(null)}>Giữ lại</Button>
            <Button
              variant="danger"
              loading={!!busy}
              onClick={() => revoking && void decide(revoking, false)}
            >
              Thu hồi
            </Button>
          </>
        }
      />
    </div>
  );
}
