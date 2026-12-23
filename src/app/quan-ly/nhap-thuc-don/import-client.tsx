"use client";

import { useRef, useState } from "react";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Notice } from "@/components/ui/card";
import { toast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/client/api";
import {
  useBranchApi,
  useBranchDownload,
  useBranchLink,
  useBranchScope,
} from "@/lib/client/branch-scope";

interface Result {
  imported: number;
  created?: number;
  updated?: number;
  rows: number;
  /** Dòng ghi tên chi nhánh khác trong file xuất gộp, không nhập vào chi nhánh này. */
  skipped?: number;
  errors: { row: number; message: string }[];
}

// Nhập thực đơn từ Excel (1A.1.12): kiểm tra trước, có lỗi thì không nhập dòng nào.
export function ImportClient() {
  const apiFetch = useBranchApi();
  const downloadFile = useBranchDownload();
  const link = useBranchLink();
  const { options, selected, nameOf } = useBranchScope();
  // Quán nhiều chi nhánh thì ghi rõ file đang nhập vào đâu; một chi nhánh thì không cần nhắc
  const branch = options.length > 1 && selected ? nameOf(selected) : "";
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [checked, setChecked] = useState<Result | null>(null);
  const [done, setDone] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);

  async function send(dryRun: boolean) {
    if (!file) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const r = await apiFetch<Result>(`/api/admin/menu/import${dryRun ? "?kiem-tra=1" : ""}`, {
        body: form,
      });
      if (dryRun) setChecked(r);
      else {
        setDone(r);
        if (r.errors.length === 0)
          toast.success(`Đã nhập ${r.imported} món${branch ? ` vào ${branch}` : ""}`);
      }
    } catch (e) {
      toast.error("Không nhập được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={["Thực đơn", "Nhập từ Excel"]}
        title="Nhập thực đơn từ Excel"
        description="Mỗi dòng một món. Mã món đã có thì cập nhật, mã mới hoặc để trống thì thêm món. Có một dòng lỗi thì không nhập dòng nào."
        actions={
          <Button
            variant="outline"
            onClick={() =>
              downloadFile("/api/admin/menu/export", "thuc-don-mau.xlsx").catch((e) =>
                toast.error("Không tải được", errorMessage(e)),
              )
            }
          >
            <Download size={16} /> Tải file mẫu (thực đơn hiện tại)
          </Button>
        }
      />
      {branch ? (
        <Notice tone="blue">
          File sẽ nhập vào thực đơn của <b>{branch}</b>. Muốn nhập cho chi nhánh khác thì chọn chi
          nhánh đó ở hàng lọc phía trên trước khi chọn file.
        </Notice>
      ) : null}
      <Card className="p-5">
        <div className="flex flex-col items-center gap-3 rounded-card border-2 border-dashed border-line-2 px-6 py-10 text-center">
          <FileSpreadsheet size={36} className="text-brand-700" />
          <div className="font-semibold">{file ? file.name : "Chọn file .xlsx"}</div>
          <div className="text-sm text-subtle">
            Cột: Mã món, Tên món, Nhóm, Nhóm cha, Đơn vị, Giá bán, Bán theo cân, Thuế suất, Bia rượu
            thuốc lá, Khu chế biến, Cỡ, Mô tả, Đang bán
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => fileRef.current?.click()}>
              <Upload size={16} /> Chọn file
            </Button>
            <Button
              variant="primary"
              disabled={!file}
              loading={busy && !checked}
              onClick={() => void send(true)}
            >
              Kiểm tra file
            </Button>
          </div>
          <input
            ref={fileRef}
            type="file"
            hidden
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setChecked(null);
              setDone(null);
            }}
          />
        </div>
      </Card>

      {checked ? (
        <Card className="pb-5">
          <CardHeader
            title={
              checked.errors.length
                ? `File có ${checked.errors.length} lỗi`
                : `File hợp lệ: ${checked.rows} món`
            }
            description={
              checked.errors.length
                ? "Sửa các dòng dưới đây trong file rồi chọn lại file. Chưa có món nào được nhập."
                : `Bấm Nhập để đưa vào thực đơn${branch ? ` của ${branch}` : ""}.` +
                  (checked.skipped ? ` Bỏ qua ${checked.skipped} dòng ghi tên chi nhánh khác.` : "")
            }
            actions={
              checked.errors.length === 0 && !done ? (
                <Button variant="primary" loading={busy} onClick={() => void send(false)}>
                  Nhập {checked.rows} món{branch ? ` vào ${branch}` : ""}
                </Button>
              ) : null
            }
          />
          {checked.errors.length ? (
            <div className="mt-3 overflow-x-auto px-5">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line-soft text-left text-[13px] text-subtle">
                    <th className="w-20 py-2 font-semibold">Dòng</th>
                    <th className="font-semibold">Lỗi</th>
                  </tr>
                </thead>
                <tbody>
                  {checked.errors.map((e, i) => (
                    <tr key={i} className="border-b border-line-soft last:border-0">
                      <td className="num py-2 font-semibold">{e.row}</td>
                      <td className="text-danger-700">{e.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </Card>
      ) : null}

      {done && done.errors.length === 0 ? (
        <Notice tone="green">
          Đã nhập {done.imported} món ({done.created ?? 0} món mới, {done.updated ?? 0} món cập
          nhật).{" "}
          <Link href={link("/quan-ly/mon")} className="font-semibold underline">
            Xem thực đơn
          </Link>
        </Notice>
      ) : null}
      <Notice tone="gold">
        Combo không nhập bằng file; khai báo ở trang Combo sau khi đã có món.
      </Notice>
    </div>
  );
}
