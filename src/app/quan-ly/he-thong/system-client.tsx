"use client";

import { Grid } from "@/components/admin/data-table";
import { useEffect, useState } from "react";
import { BranchIn, BranchName } from "@/components/admin/branch-scope";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Empty, Notice, Stat } from "@/components/ui/card";
import { Badge, type Tone } from "@/components/ui/badge";
import { Pills, Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi, useBranchScope } from "@/lib/client/branch-scope";
import { useApi } from "@/lib/client/use-api";
import { useConnectionStatus, useServerEvents } from "@/lib/client/events";
import { formatTime } from "@/lib/format";
import { ExportTab } from "./export-tab";
import { BackupTab } from "./backup-tab";
import { DeviceApprovals } from "@/components/auth/device-list";

interface Job {
  id: string;
  branchId: string;
  type: string;
  label: string | null;
  status: "PENDING" | "RUNNING" | "RETRYING" | "DONE" | "FAILED" | "WAITING" | "SENT" | "HELD";
  attempts: number;
  maxAttempts: number;
  skipped: string | null;
  lastError: string | null;
  createdAt: string;
  runAt: string;
  finishedAt: string | null;
}

const TYPE_LABEL: Record<string, string> = {
  print: "In",
  "einvoice.issue": "Phát hành HĐĐT",
  "einvoice.correct": "Sửa HĐĐT",
  backup: "Sao lưu",
  "backup.copy": "Chép sao lưu ra ổ ngoài",
  "backup.offsite": "Gửi sao lưu ra ngoài VPS",
};

const STATUS: Record<Job["status"], { label: string; tone: Tone }> = {
  PENDING: { label: "Đang chờ", tone: "gray" },
  RUNNING: { label: "Đang chạy", tone: "blue" },
  RETRYING: { label: "Đang thử lại", tone: "amber" },
  DONE: { label: "Xong", tone: "green" },
  FAILED: { label: "Lỗi cần xử lý", tone: "red" },
  WAITING: { label: "Chờ trạm in", tone: "gray" },
  SENT: { label: "Trạm đang in", tone: "blue" },
  HELD: { label: "Chờ thu ngân chọn", tone: "amber" },
};

type Tab = "queue" | "backup" | "live" | "export";

/** Tên thẻ trên địa chỉ trang (?tab=...). */
const TAB_PARAM: Record<Tab, string> = {
  queue: "hang-doi",
  backup: "sao-luu",
  live: "ket-noi",
  export: "xuat",
};

/**
 * Việc của cả máy chủ (sao lưu, thử kết nối, duyệt máy) vẫn phải gửi kèm một chi nhánh cụ thể. Đang xem tất cả
 * thì gửi qua chi nhánh đầu tiên, vì các chi nhánh chạy chung một máy chủ.
 */
function useServerBranch() {
  const { all, options } = useBranchScope();
  return all ? options[0]?.id : undefined;
}

export function SystemClient({
  canSystem,
  canExport,
  deviceApproval,
  today,
  tab: opened,
}: {
  canSystem: boolean;
  canExport: boolean;
  /** Chạy trên tên miền thì máy mới phải được duyệt (8A.3). */
  deviceApproval: boolean;
  today: string;
  tab?: string;
}) {
  const allowed: Tab[] = [
    ...(canSystem ? (["queue", "backup", "live"] as const) : []),
    ...(canExport ? (["export"] as const) : []),
  ];
  const [tab, setTab] = useState<Tab>(
    () => allowed.find((t) => TAB_PARAM[t] === opened) ?? allowed[0],
  );
  const serverBranch = useServerBranch();

  // Ghi thẻ đang mở vào địa chỉ để đổi chi nhánh xong vẫn ở đúng thẻ đó
  function openTab(next: Tab) {
    setTab(next);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", TAB_PARAM[next]);
    window.history.replaceState(null, "", url);
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Hệ thống", "Hàng đợi, sao lưu"]}
        title="Hàng đợi, sao lưu"
        description="In, hóa đơn điện tử, sao lưu chạy qua hàng đợi để không làm chậm thu ngân"
      />
      <Tabs<Tab>
        value={tab}
        onChange={openTab}
        items={[
          ...(canSystem
            ? [
                { value: "queue" as const, label: "Hàng đợi công việc" },
                { value: "backup" as const, label: "Sao lưu" },
                { value: "live" as const, label: "Kết nối, thiết bị" },
              ]
            : []),
          ...(canExport ? [{ value: "export" as const, label: "Xuất dữ liệu" }] : []),
        ]}
      />
      {tab === "export" ? (
        <ExportTab today={today} />
      ) : tab === "queue" ? (
        <QueueTab />
      ) : tab === "backup" ? (
        <BackupTab />
      ) : (
        <div className="flex flex-col gap-5">
          {deviceApproval ? (
            <Card className="pb-5">
              <CardHeader
                title="Duyệt máy"
                description="Máy lạ biết PIN cũng không vào được khi chưa duyệt."
              />
              <div className="px-5 pt-3">
                {serverBranch ? (
                  <BranchIn branch={serverBranch}>
                    <DeviceApprovals />
                  </BranchIn>
                ) : (
                  <DeviceApprovals />
                )}
              </div>
            </Card>
          ) : null}
          <LiveTab />
        </div>
      )}
    </div>
  );
}

function QueueTab() {
  const apiFetch = useBranchApi();
  const { all, options } = useBranchScope();
  const showBranch = all && options.length > 1;
  const [type, setType] = useState("");
  const { data, error } = useApi<{
    counts: { pending: number; retrying: number; failed: number; doneToday: number };
    jobs: Job[];
  }>(`/api/admin/queue${type ? `?type=${encodeURIComponent(type)}` : ""}`, ["queue.changed"]);
  useEffect(() => {
    if (error) toast.error("Không tải được hàng đợi", error);
  }, [error]);

  async function retry(job: Job) {
    try {
      await apiFetch(`/api/admin/queue/${job.id}/retry`, { method: "POST", branch: job.branchId });
      toast.success("Đã đưa việc vào chạy lại");
    } catch (e) {
      toast.error("Không chạy lại được", errorMessage(e));
    }
  }

  return (
    <>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Đang chờ" value={data?.counts.pending ?? "–"} />
        <Stat label="Đang thử lại" value={data?.counts.retrying ?? "–"} />
        <Stat
          label="Lỗi cần xử lý"
          value={data?.counts.failed ?? "–"}
          tone={data?.counts.failed ? "danger" : undefined}
        />
        <Stat label="Xong hôm nay" value={data?.counts.doneToday ?? "–"} />
      </div>
      <Card className="overflow-hidden">
        <div className="px-5 pt-5">
          <Pills
            value={type}
            onChange={setType}
            items={[
              { value: "", label: "Tất cả" },
              { value: "print", label: "In" },
              { value: "einvoice.", label: "Hóa đơn điện tử" },
              { value: "backup", label: "Sao lưu" },
            ]}
          />
        </div>
        <div className="mt-3 min-w-0 pb-4">
          <Grid
            labels={[
              "Loại việc",
              ...(showBranch ? ["Chi nhánh"] : []),
              "Đối tượng",
              "Tạo lúc",
              "Số lần thử",
              "Trạng thái",
              "Lỗi gần nhất",
              "",
            ]}
            numeric={[showBranch ? 4 : 3]}
          >
            {data?.jobs.map((j) => (
              <tr key={j.id} className="border-b border-line-soft last:border-0">
                <td className="py-3 font-semibold">{TYPE_LABEL[j.type] ?? j.type}</td>
                {showBranch ? (
                  <td>
                    <BranchName id={j.branchId} />
                  </td>
                ) : null}
                <td>{j.label ?? "—"}</td>
                <td className="num">{formatTime(j.createdAt)}</td>
                <td className="num">{j.attempts}</td>
                <td>
                  <Badge tone={j.skipped ? "gray" : STATUS[j.status].tone}>
                    {j.skipped ? "Đã bỏ qua" : STATUS[j.status].label}
                  </Badge>
                  {j.status === "RETRYING" ? (
                    <span className="ml-2 text-xs text-subtle">
                      thử lại lúc {formatTime(j.runAt)}
                    </span>
                  ) : null}
                </td>
                <td className="max-w-[360px] py-3 text-subtle">
                  {j.status === "DONE" ? j.skipped : (j.lastError ?? "")}
                </td>
                <td className="text-right">
                  {["FAILED", "RETRYING", "HELD"].includes(j.status) ? (
                    <Button size="sm" onClick={() => retry(j)}>
                      Chạy lại
                    </Button>
                  ) : null}
                </td>
              </tr>
            ))}
          </Grid>
          {data && data.jobs.length === 0 ? <Empty title="Chưa có việc nào" /> : null}
          <Notice tone="gold" className="mt-4">
            Việc lỗi mạng tự thử lại với khoảng chờ tăng dần. Việc lỗi dữ liệu dừng lại để người xử
            lý. Mỗi việc có mã chống trùng nên chạy lại không bị in hoặc phát hành hai lần.
          </Notice>
        </div>
      </Card>
    </>
  );
}

function LiveTab() {
  const apiFetch = useBranchApi();
  const branch = useServerBranch();
  const status = useConnectionStatus();
  const [pings, setPings] = useState<
    { from: string; device: string | null; sentAt: string; receivedAt: string }[]
  >([]);
  useServerEvents(["demo.ping"], (e) => {
    if (e.type !== "demo.ping") return;
    const d = e.data as { from: string; device: string | null; sentAt: string };
    setPings((p) => [{ ...d, receivedAt: new Date().toISOString() }, ...p].slice(0, 10));
  });
  async function ping() {
    try {
      await apiFetch("/api/admin/realtime-test", { method: "POST", branch });
    } catch (e) {
      toast.error("Không gửi được", errorMessage(e));
    }
  }
  return (
    <Card className="pb-5">
      <CardHeader
        title="Thử cập nhật tức thời"
        description="Mở trang này trên hai thiết bị. Bấm ở máy này, máy kia phải thấy trong vòng 2 giây."
        actions={
          <Button variant="primary" onClick={ping}>
            Gửi tín hiệu thử
          </Button>
        }
      />
      <div className="px-5 pt-3 text-sm">
        Kết nối với máy chủ:{" "}
        <Badge tone={status === "online" ? "green" : status === "offline" ? "red" : "amber"}>
          {status === "online"
            ? "Đang kết nối"
            : status === "offline"
              ? "Mất kết nối, đang nối lại"
              : "Đang kết nối…"}
        </Badge>
      </div>
      <ul className="mt-3 flex flex-col gap-2 px-5">
        {pings.map((p, i) => (
          <li key={i} className="rounded-xl border border-line px-3.5 py-2.5 text-sm">
            <b>{p.from}</b> {p.device ? `(${p.device})` : ""} gửi lúc {formatTime(p.sentAt)} · nhận
            sau{" "}
            <b>{Math.max(0, new Date(p.receivedAt).getTime() - new Date(p.sentAt).getTime())} ms</b>
          </li>
        ))}
        {pings.length === 0 ? (
          <li className="text-sm text-subtle">Chưa nhận tín hiệu nào.</li>
        ) : null}
      </ul>
    </Card>
  );
}
