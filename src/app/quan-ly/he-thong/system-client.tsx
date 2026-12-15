"use client";

import { useEffect, useState } from "react";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Empty, Notice, Stat } from "@/components/ui/card";
import { Badge, type Tone } from "@/components/ui/badge";
import { Pills, Tabs } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { useApi } from "@/lib/client/use-api";
import { useConnectionStatus, useServerEvents } from "@/lib/client/events";
import { formatDateTime, formatTime } from "@/lib/format";
import { ExportTab } from "./export-tab";

interface Job {
  id: string;
  type: string;
  label: string | null;
  status: "PENDING" | "RUNNING" | "RETRYING" | "DONE" | "FAILED";
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  createdAt: string;
  runAt: string;
  finishedAt: string | null;
}

const TYPE_LABEL: Record<string, string> = {
  print: "In",
  "einvoice.issue": "Phát hành HĐĐT",
  backup: "Sao lưu",
};

const STATUS: Record<Job["status"], { label: string; tone: Tone }> = {
  PENDING: { label: "Đang chờ", tone: "gray" },
  RUNNING: { label: "Đang chạy", tone: "blue" },
  RETRYING: { label: "Đang thử lại", tone: "amber" },
  DONE: { label: "Xong", tone: "green" },
  FAILED: { label: "Lỗi cần xử lý", tone: "red" },
};

type Tab = "queue" | "backup" | "live" | "export";

export function SystemClient({
  canSystem,
  canExport,
  today,
  initialTab,
}: {
  canSystem: boolean;
  canExport: boolean;
  today: string;
  initialTab: Tab;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Hệ thống", "Hàng đợi, sao lưu"]}
        title="Hàng đợi, sao lưu"
        description="In, hóa đơn điện tử, sao lưu chạy qua hàng đợi để không làm chậm thu ngân"
      />
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        items={[
          ...(canSystem
            ? [
                { value: "queue" as const, label: "Hàng đợi công việc" },
                { value: "backup" as const, label: "Sao lưu" },
                { value: "live" as const, label: "Kiểm tra kết nối" },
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
        <LiveTab />
      )}
    </div>
  );
}

function QueueTab() {
  const [type, setType] = useState("");
  const { data, error } = useApi<{
    counts: { pending: number; retrying: number; failed: number; doneToday: number };
    jobs: Job[];
  }>(`/api/admin/queue${type ? `?type=${encodeURIComponent(type)}` : ""}`, ["queue.changed"]);
  useEffect(() => {
    if (error) toast.error("Không tải được hàng đợi", error);
  }, [error]);

  async function retry(id: string) {
    try {
      await apiFetch(`/api/admin/queue/${id}/retry`, { method: "POST" });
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
        <div className="mt-3 overflow-x-auto px-5 pb-5">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="border-b border-line-soft text-left text-[13px] text-subtle">
                <th className="py-2.5 font-semibold">Loại việc</th>
                <th className="font-semibold">Đối tượng</th>
                <th className="font-semibold">Tạo lúc</th>
                <th className="font-semibold">Số lần thử</th>
                <th className="font-semibold">Trạng thái</th>
                <th className="font-semibold">Lỗi gần nhất</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data?.jobs.map((j) => (
                <tr key={j.id} className="border-b border-line-soft last:border-0">
                  <td className="py-3 font-semibold">{TYPE_LABEL[j.type] ?? j.type}</td>
                  <td>{j.label ?? "—"}</td>
                  <td className="num">{formatTime(j.createdAt)}</td>
                  <td className="num">{j.attempts}</td>
                  <td>
                    <Badge tone={STATUS[j.status].tone}>{STATUS[j.status].label}</Badge>
                    {j.status === "RETRYING" ? (
                      <span className="ml-2 text-xs text-subtle">
                        thử lại lúc {formatTime(j.runAt)}
                      </span>
                    ) : null}
                  </td>
                  <td className="max-w-[360px] py-3 text-subtle">
                    {j.status === "DONE" ? "" : (j.lastError ?? "")}
                  </td>
                  <td className="text-right">
                    {j.status === "FAILED" || j.status === "RETRYING" ? (
                      <Button size="sm" onClick={() => retry(j.id)}>
                        Chạy lại
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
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

function BackupTab() {
  const { data, error } = useApi<{
    dir: string;
    backups: { name: string; bytes: number; createdAt: string }[];
  }>("/api/admin/backups", ["queue.changed"]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (error) toast.error("Không tải được danh sách sao lưu", error);
  }, [error]);

  async function run() {
    setBusy(true);
    try {
      await apiFetch("/api/admin/backups", { method: "POST" });
      toast.success("Đã bắt đầu sao lưu", "Kết quả hiện trong danh sách sau vài giây.");
    } catch (e) {
      toast.error("Không sao lưu được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="pb-5">
      <CardHeader
        title="Bản sao lưu"
        description={
          data
            ? `Lưu tại ${data.dir}. Tự sao lưu mỗi đêm sau giờ cắt ngày, giữ 30 bản gần nhất.`
            : undefined
        }
        actions={
          <Button variant="primary" loading={busy} onClick={run}>
            Sao lưu ngay
          </Button>
        }
      />
      <div className="mt-3 overflow-x-auto px-5">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b border-line-soft text-left text-[13px] text-subtle">
              <th className="py-2.5 font-semibold">Tệp</th>
              <th className="font-semibold">Lúc</th>
              <th className="text-right font-semibold">Dung lượng</th>
            </tr>
          </thead>
          <tbody>
            {data?.backups.map((b) => (
              <tr key={b.name} className="border-b border-line-soft last:border-0">
                <td className="py-3 font-mono text-[13px]">{b.name}</td>
                <td className="num">{formatDateTime(b.createdAt)}</td>
                <td className="num text-right">{(b.bytes / 1024).toFixed(0)} KB</td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && data.backups.length === 0 ? <Empty title="Chưa có bản sao lưu nào" /> : null}
      </div>
      <Notice tone="blue" className="mx-5 mt-4">
        Khôi phục chạy bằng lệnh trên máy chủ:{" "}
        <code>pnpm restore -- &lt;tệp&gt; --db &lt;tên cơ sở dữ liệu&gt; --yes</code>. Xem hướng dẫn
        trong docs/VAN-HANH.md.
      </Notice>
    </Card>
  );
}

function LiveTab() {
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
      await apiFetch("/api/admin/realtime-test", { method: "POST" });
    } catch (e) {
      toast.error("Không gửi được", errorMessage(e));
    }
  }
  return (
    <Card className="max-w-3xl pb-5">
      <CardHeader
        title="Thử cập nhật tức thời"
        description="Mở trang này trên hai thiết bị trong wifi quán. Bấm ở máy này, máy kia phải thấy trong vòng 2 giây."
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
          <li key={i} className="rounded-[12px] border border-line px-3.5 py-2.5 text-sm">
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
