"use client";

import { Grid } from "@/components/admin/data-table";
import { useEffect, useState } from "react";
import Link from "next/link";
import { CloudUpload, HardDrive, Printer } from "lucide-react";
import { BranchName } from "@/components/admin/branch-scope";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Empty, Notice } from "@/components/ui/card";
import { Badge, type Tone } from "@/components/ui/badge";
import { Field, Input, Select, Switch } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi, useBranchLink, useBranchScope, useUnsaved } from "@/lib/client/branch-scope";
import { useApi } from "@/lib/client/use-api";
import { formatDateTime } from "@/lib/format";
import type { BackupRow, BackupRowState } from "@/modules/system/backup-admin";
import type { SystemAlert } from "@/modules/system/alerts";

// Sao lưu (1B.7.1, KE-HOACH 5.10): cài đặt, các lần sao lưu và kết quả chép ra ổ cứng ngoài.

type Settings = { externalDir: string; keep: number; afterShiftClose: boolean; cutoff: string };

interface Overview {
  dir: string;
  settings: Settings;
  localCount: number;
  localBytes: number;
  externalCount: number | null;
  externalPresent: boolean | null;
  offsite: { on: boolean; lastOkAt: string | null; count: number | null };
  domain: boolean;
  alerts: SystemAlert[];
  /** Xem tất cả chi nhánh thì mỗi dòng ghi thêm chi nhánh đã chạy lần sao lưu đó. */
  rows: (BackupRow & { branchId?: string })[];
  /** Chỉ có khi xem tất cả chi nhánh: cài đặt của từng nơi và các nơi có đang cài khác nhau không. */
  branches?: { branchId: string; settings: Settings }[];
  mixed?: boolean;
}

const STATE: Record<BackupRowState, { label: string; tone: Tone }> = {
  scheduled: { label: "Hẹn giờ", tone: "gray" },
  running: { label: "Đang chạy", tone: "blue" },
  retrying: { label: "Đang thử lại", tone: "amber" },
  failed: { label: "Lỗi", tone: "red" },
  done: { label: "Thành công", tone: "green" },
  copying: { label: "Đã lưu, đang chép ra ổ ngoài", tone: "blue" },
  copied: { label: "Thành công, đã chép ra ổ ngoài", tone: "green" },
  copy_retrying: { label: "Đã lưu, đang thử chép lại ra ổ ngoài", tone: "amber" },
  copy_failed: { label: "Đã lưu trên máy chủ, chưa chép ra ổ ngoài", tone: "amber" },
};

const KEEP = [7, 14, 30, 60, 90];

function size(bytes: number) {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

const patch = (s: Settings) => ({
  externalDir: s.externalDir.trim(),
  keep: s.keep,
  afterShiftClose: s.afterShiftClose,
});

// Các chi nhánh chạy chung một máy chủ nên sao lưu là một: xem tất cả chi nhánh thì các lần sao lưu gom vào một
// danh sách, cài đặt sửa ở đây ghi cho mọi chi nhánh; lọc một chi nhánh thì xem và sửa riêng nơi đó.
export function BackupTab() {
  const apiFetch = useBranchApi();
  const link = useBranchLink();
  const { all, options, nameOf } = useBranchScope();
  const showBranch = all && options.length > 1;
  const { data, error, setData } = useApi<Overview>("/api/admin/backups", ["queue.changed"]);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<Overview["settings"] | null>(null);
  useEffect(() => {
    if (error) toast.error("Không tải được thông tin sao lưu", error);
  }, [error]);
  const form = draft ?? data?.settings ?? null;
  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(data?.settings);
  useUnsaved(dirty);

  async function run() {
    setBusy(true);
    try {
      // Một lần sao lưu chép cả cơ sở dữ liệu nên đang xem tất cả thì gửi qua chi nhánh đầu tiên là đủ
      await apiFetch("/api/admin/backups", {
        method: "POST",
        branch: data?.branches?.[0].branchId,
      });
      toast.success("Đã bắt đầu sao lưu", "Kết quả hiện trong danh sách sau vài giây.");
    } catch (e) {
      toast.error("Không sao lưu được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!form || !data) return;
    setSaving(true);
    try {
      if (data.branches) {
        // Chỉ ghi những ô vừa sửa vào từng chi nhánh; ô không đụng tới thì mỗi nơi giữ nguyên
        const now = patch(form);
        const was = patch(data.settings);
        const changed = Object.fromEntries(
          (Object.keys(now) as (keyof typeof now)[])
            .filter((k) => now[k] !== was[k])
            .map((k) => [k, now[k]]),
        );
        for (const b of data.branches)
          await apiFetch("/api/admin/backups", {
            method: "PATCH",
            body: { ...patch(b.settings), ...changed },
            branch: b.branchId,
          });
        setData(await apiFetch<Overview>("/api/admin/backups"));
      } else
        setData(
          await apiFetch<Overview>("/api/admin/backups", { method: "PATCH", body: patch(form) }),
        );
      setDraft(null);
      toast.success("Đã lưu cài đặt sao lưu");
    } catch (e) {
      toast.error("Chưa lưu được", errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  async function retry(id: string, branch?: string) {
    try {
      await apiFetch(`/api/admin/queue/${id}/retry`, { method: "POST", branch });
      toast.success("Đã cho chạy lại");
    } catch (e) {
      toast.error("Không chạy lại được", errorMessage(e));
    }
  }

  const set = (patch: Partial<Overview["settings"]>) => form && setDraft({ ...form, ...patch });

  return (
    <div className="grid gap-5 xl:grid-cols-[380px_1fr]">
      <Card className="self-start pb-5">
        <CardHeader title="Sao lưu tự động" />
        {form ? (
          <div className="flex flex-col gap-4 px-5 pt-3 text-sm">
            {data?.branches ? (
              <Notice tone={data.mixed ? "gold" : "blue"}>
                Các chi nhánh chạy chung một máy chủ nên sao lưu là một. Ô nào sửa ở đây thì lưu cho
                mọi chi nhánh.
                {data.mixed
                  ? ` Hiện các chi nhánh cài khác nhau, bên dưới là cài đặt của ${nameOf(data.branches[0].branchId)}. Lọc từng chi nhánh để xem và sửa riêng.`
                  : null}
              </Notice>
            ) : null}
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-semibold">Mỗi đêm</div>
                <div className="text-xs text-subtle">
                  Sau giờ cắt ngày ({form.cutoff}); máy tắt qua đêm thì sao lưu ngay khi bật lại.
                  Luôn bật.
                </div>
              </div>
              <Switch checked onChange={() => {}} disabled label="Sao lưu mỗi đêm" />
            </div>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-semibold">Mỗi lần kết ca</div>
                <div className="text-xs text-subtle">Chạy sau khi kết ca 2 phút.</div>
              </div>
              <Switch
                checked={form.afterShiftClose}
                onChange={(v) => set({ afterShiftClose: v })}
                label="Sao lưu mỗi lần kết ca"
              />
            </div>
            <Field
              label="Lưu trên máy chủ"
              hint={`${data?.localCount ?? 0} bản, ${size(data?.localBytes ?? 0)}. Đổi chỗ lưu này trong tệp .env (BACKUP_DIR).`}
            >
              <Input value={data?.dir ?? ""} readOnly disabled />
            </Field>
            {data?.domain || data?.offsite.on ? (
              <div className="rounded-xl border border-line p-3">
                <div className="flex items-center gap-2 font-semibold">
                  <CloudUpload size={16} className="text-brand-700" /> Bản sao ngoài VPS
                </div>
                <p className="mt-1 text-xs text-subtle">
                  {!data.offsite.on
                    ? "Chưa khai báo. Người cài máy chủ làm theo mục Sao lưu ra ngoài VPS trong hướng dẫn vận hành."
                    : data.offsite.lastOkAt
                      ? `Gửi gần nhất ${formatDateTime(data.offsite.lastOkAt)}${data.offsite.count ? ` · đang giữ ${data.offsite.count} bản` : ""}. Đã mã hóa, cần mã khóa mới mở được.`
                      : "Đã khai báo, chưa gửi bản nào. Bấm Sao lưu ngay để kiểm tra."}
                </p>
              </div>
            ) : null}
            {!data?.domain || form.externalDir ? (
              <Field
                label="Chép ra ổ cứng ngoài"
                hint={
                  form.externalDir
                    ? "Thư mục phải có sẵn trên ổ ngoài. Để trống nếu chưa có ổ ngoài."
                    : "Đường dẫn đầy đủ, ví dụ /Volumes/BACKUP-01/PosCRM hoặc E:\\PosCRM. Để trống nếu chưa có ổ ngoài."
                }
              >
                <Input
                  value={form.externalDir}
                  onChange={(e) => set({ externalDir: e.target.value })}
                  placeholder="Chưa khai báo"
                  spellCheck={false}
                />
              </Field>
            ) : null}
            {data?.settings.externalDir ? (
              <div className="flex items-center gap-2 text-xs">
                <HardDrive size={15} className="text-subtle" />
                {data.externalPresent ? (
                  <span>
                    Ổ ngoài đang cắm · <b>{data.externalCount ?? 0}</b> bản
                  </span>
                ) : (
                  <span className="font-semibold text-danger-700">Không thấy ổ ngoài</span>
                )}
              </div>
            ) : null}
            <Field label="Giữ lại" hint="Ở mỗi nơi lưu; bản cũ hơn tự xóa.">
              <Select value={form.keep} onChange={(e) => set({ keep: Number(e.target.value) })}>
                {KEEP.map((k) => (
                  <option key={k} value={k}>
                    {k} bản gần nhất
                  </option>
                ))}
              </Select>
            </Field>
            <div className="text-xs text-subtle">
              Sao lưu lỗi, quá 30 giờ chưa có bản mới, hoặc không thấy ổ ngoài thì báo ở đầu trang
              quản lý cho người có quyền hệ thống.
            </div>
            <div className="flex gap-2">
              <Button variant="primary" loading={saving} disabled={!dirty} onClick={save}>
                Lưu cài đặt
              </Button>
              {dirty ? <Button onClick={() => setDraft(null)}>Hủy</Button> : null}
            </div>
          </div>
        ) : null}
      </Card>

      <Card className="pb-5">
        <CardHeader
          title="Các lần sao lưu"
          actions={
            <Button variant="primary" loading={busy} onClick={run}>
              Sao lưu ngay
            </Button>
          }
        />
        <div className="mt-3 min-w-0">
          <Grid
            labels={[
              "Thời gian",
              "Loại",
              ...(showBranch ? ["Chi nhánh"] : []),
              "Dung lượng",
              "Kết quả",
              "",
            ]}
            numeric={[showBranch ? 3 : 2]}
          >
            {data?.rows.map((r) => (
              <tr key={r.id} className="border-b border-line-soft align-top last:border-0">
                <td className="num py-3 whitespace-nowrap">{formatDateTime(r.at)}</td>
                <td className="py-3 whitespace-nowrap">{r.reason}</td>
                {showBranch ? (
                  <td className="py-3">
                    <BranchName id={r.branchId ?? ""} />
                  </td>
                ) : null}
                <td className="num py-3 text-right whitespace-nowrap">
                  {r.bytes != null ? size(r.bytes) : "—"}
                </td>
                <td className="py-3 pl-4">
                  <Badge tone={STATE[r.state].tone}>{STATE[r.state].label}</Badge>
                  {r.error ? (
                    <div className="mt-1 max-w-[420px] text-xs break-words text-danger-700">
                      {r.error}
                    </div>
                  ) : null}
                  {r.file ? (
                    <div className="mt-1 font-mono text-[11px] text-subtle">{r.file}</div>
                  ) : null}
                </td>
                <td className="py-3 text-right">
                  {r.retryJobId ? (
                    <Button size="sm" onClick={() => void retry(r.retryJobId!, r.branchId)}>
                      Chạy lại
                    </Button>
                  ) : null}
                </td>
              </tr>
            ))}
          </Grid>
          {data && data.rows.length === 0 ? <Empty title="Chưa có lần sao lưu nào" /> : null}
        </div>
        <Notice tone="blue" className="mx-5 mt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>
              Khôi phục làm trên máy chủ theo &quot;Hướng dẫn khôi phục&quot; in sẵn đặt cạnh máy
              chủ. Khôi phục ghi đè toàn bộ dữ liệu nên không có nút khôi phục ở đây.
            </span>
            <Link
              href={link("/quan-ly/he-thong/khoi-phuc")}
              className="inline-flex items-center gap-1.5 font-semibold whitespace-nowrap"
            >
              <Printer size={15} /> Hướng dẫn khôi phục
            </Link>
          </div>
        </Notice>
      </Card>
    </div>
  );
}
