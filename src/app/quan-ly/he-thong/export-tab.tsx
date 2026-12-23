"use client";

import { BranchSelect } from "@/components/admin/branch-scope";
import { BRANCH_HEADER } from "@/lib/branch-scope";
import { useBranchScope } from "@/lib/client/branch-scope";
import { DateInput } from "@/components/admin/date-input";
import { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Notice } from "@/components/ui/card";
import { Pills } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { formatDayKey } from "@/lib/format";

// Xuất toàn bộ dữ liệu ra Excel (1B.6.3, KE-HOACH 5.9).

const CATALOG = [
  "Thực đơn (cùng mẫu file nhập)",
  "Combo, topping, khu chế biến",
  "Bàn (cùng mẫu file nhập)",
  "Hình thức thanh toán, thu khác, lý do",
  "Khách hàng",
  "Người dùng, vai trò và quyền",
  "Cài đặt",
];
const TRANSACTIONS = [
  "Đơn hàng (cả đơn hủy, đơn ghép, đơn đang mở)",
  "Món trong đơn, thu khác trong đơn",
  "Thanh toán",
  "Ca, phiếu thu chi",
  "Hóa đơn điện tử",
  "Nhật ký thao tác",
];

function fileName(res: Response, fallback: string) {
  const m = /filename\*=UTF-8''([^;]+)/.exec(res.headers.get("content-disposition") ?? "");
  return m ? decodeURIComponent(m[1]) : fallback;
}

export function ExportTab({ today }: { today: string }) {
  const [scope, setScope] = useState<"all" | "range">("all");
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [busy, setBusy] = useState(false);
  const { all, options, selected } = useBranchScope();
  const many = options.length > 1;
  // Mỗi file là dữ liệu của một chi nhánh: đang xem tất cả thì chọn nơi cần xuất, mặc định chi nhánh chính
  const [picked, setPicked] = useState(options[0]?.id);
  const branch = options.find((b) => b.id === (all ? picked : selected));

  async function run() {
    if (!branch) return;
    if (scope === "range" && from > to) {
      toast.error("Khoảng ngày không hợp lệ", "Từ ngày phải trước đến ngày");
      return;
    }
    setBusy(true);
    try {
      const q = scope === "range" ? `?from=${from}&to=${to}` : "";
      const res = await fetch(`/api/admin/export${q}`, {
        credentials: "same-origin",
        headers: { [BRANCH_HEADER]: branch.id },
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        throw new Error(body?.error?.message ?? `Lỗi ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const name = fileName(res, "du-lieu.xlsx");
      // Quán nhiều chi nhánh thì ghi mã chi nhánh vào tên file để file của các nơi không trùng tên
      a.download = many ? name.replace(/\.xlsx$/, `-${branch.code}.xlsx`) : name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast.success("Đã xuất dữ liệu", a.download);
    } catch (e) {
      toast.error("Chưa xuất được", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="pb-5">
      <CardHeader
        title="Xuất toàn bộ dữ liệu"
        description={
          many
            ? "Mỗi chi nhánh một file Excel nhiều trang gồm mọi dữ liệu của chi nhánh đó. Dữ liệu là của quán, mang đi được bất cứ lúc nào."
            : "Một file Excel nhiều trang gồm mọi dữ liệu của quán. Dữ liệu là của quán, mang đi được bất cứ lúc nào."
        }
      />
      <div className="flex flex-col gap-4 px-5 pt-4">
        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-semibold text-ink-2">Giao dịch cần xuất</span>
          <Pills
            value={scope}
            onChange={setScope}
            items={[
              { value: "all", label: "Toàn bộ" },
              { value: "range", label: "Theo khoảng ngày bán hàng" },
            ]}
          />
        </div>
        {scope === "range" ? (
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-ink-2">
              Từ ngày
              <DateInput
                required
                value={from}
                max={today}
                onChange={(v) => v && setFrom(v)}
                className="w-[170px]"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-ink-2">
              Đến ngày
              <DateInput
                required
                value={to}
                max={today}
                onChange={(v) => v && setTo(v)}
                className="w-[170px]"
              />
            </label>
            <span className="pb-2.5 text-[13px] text-subtle">
              {formatDayKey(from)} đến {formatDayKey(to)}
            </span>
          </div>
        ) : null}
        <div className="grid gap-4 rounded-card bg-sunk px-4 py-3.5 text-[13px] sm:grid-cols-2">
          <div>
            <b className="text-ink">Danh mục · luôn xuất đủ</b>
            <ul className="mt-1.5 list-disc pl-4 text-ink-2">
              {CATALOG.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
          <div>
            <b className="text-ink">
              Giao dịch · {scope === "all" ? "toàn bộ" : "trong khoảng ngày đã chọn"}
            </b>
            <ul className="mt-1.5 list-disc pl-4 text-ink-2">
              {TRANSACTIONS.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {many && all ? (
            <BranchSelect items={options} value={picked ?? ""} onPick={setPicked} />
          ) : null}
          <Button variant="primary" loading={busy} disabled={!branch} onClick={() => void run()}>
            <Download size={17} /> {busy ? "Đang xuất…" : "Xuất file Excel"}
          </Button>
          {many && branch ? (
            <span className="text-[13px] text-ink-2">
              File chỉ gồm dữ liệu của {branch.name}
              {all ? "." : ". Muốn xuất nơi khác thì đổi bộ lọc chi nhánh ở đầu trang."}
            </span>
          ) : null}
        </div>
        <Notice tone="gold">
          Không có mã PIN, mật khẩu trong file. Chỉ người có quyền &quot;Xuất toàn bộ dữ liệu&quot;
          (mặc định là chủ quán) được xuất; mỗi lần xuất được ghi vào nhật ký. Đơn thuộc ngày bán
          hàng lúc thu đủ tiền, đơn hủy theo lúc hủy, đơn đang mở theo lúc mở.
        </Notice>
      </div>
    </Card>
  );
}
