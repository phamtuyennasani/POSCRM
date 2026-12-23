import type { Metadata } from "next";
import type { ReactNode } from "react";
import path from "node:path";
import { BranchScope } from "@/components/admin/branch-scope";
import { branchPage } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { env } from "@/lib/env";
import { formatDate, formatDateTime } from "@/lib/format";
import { PageHeader } from "@/components/admin/page-header";
import { Card } from "@/components/ui/card";
import { getSettings } from "@/modules/settings/settings";
import { dbParts } from "@/modules/system/backup-core";
import { backupStatus } from "@/modules/system/alerts";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "Hướng dẫn khôi phục" };

// Hướng dẫn khôi phục từng bước (1B.7.2, KE-HOACH 5.10), điền sẵn đường dẫn và tên cơ sở dữ liệu
// của quán để in ra đặt cạnh máy chủ. Không có mật khẩu trong trang này.

function Cmd({ children }: { children: ReactNode }) {
  return (
    <pre className="mt-1.5 overflow-x-auto rounded-ctl border border-line bg-sunk px-3 py-2 font-mono text-[13px] break-all whitespace-pre-wrap">
      {children}
    </pre>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3 break-inside-avoid">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-950 text-[13px] font-bold text-white print:border print:border-ink print:bg-white print:text-ink">
        {n}
      </span>
      <div className="min-w-0 flex-1 text-sm leading-relaxed">
        <div className="font-bold">{title}</div>
        {children}
      </div>
    </li>
  );
}

export default async function RestoreGuidePage({
  searchParams,
}: PageProps<"/quan-ly/he-thong/khoi-phuc">) {
  const { me, view } = await branchPage(searchParams, "single", P.SYSTEM);
  const [s, status] = await Promise.all([getSettings(me.branchId), backupStatus(me.branchId)]);
  const appDir = process.cwd();
  const backupDir = path.resolve(env().BACKUP_DIR);
  const main = dbParts(env().DATABASE_URL).database;
  const trial = `${main}_thu`;
  const ext = s["backup.externalDir"];
  const latest = status.lastOkFile ? path.join(backupDir, status.lastOkFile) : null;
  const file = latest ?? path.join(backupDir, "<tên file>.sql.gz");
  return (
    <BranchScope view={view}>
      <div className="flex flex-col gap-5">
        <div className="print:hidden">
          <PageHeader
            crumbs={["Hệ thống", "Hàng đợi, sao lưu", "Hướng dẫn khôi phục"]}
            title="Hướng dẫn khôi phục"
            description="In ra, đặt cạnh máy chủ. Làm khi máy chủ hỏng hoặc dữ liệu bị mất."
            actions={<PrintButton />}
          />
        </div>
        <Card className="px-6 py-6 print:border-0 print:p-0 print:shadow-none">
          <h1 className="text-xl font-bold">Hướng dẫn khôi phục dữ liệu PosCRM</h1>
          <p className="mt-1 text-sm text-subtle">
            {s["store.name"]}
            {s["store.phone"] ? ` · ${s["store.phone"]}` : ""} · in ngày{" "}
            {formatDate(new Date(), s["day.timezone"])}
          </p>

          <table className="mt-4 w-full text-sm">
            <tbody className="[&_td]:border-b [&_td]:border-line-soft [&_td]:py-2 [&_td]:align-top">
              <tr>
                <td className="w-[210px] pr-3 text-subtle">Thư mục phần mềm</td>
                <td className="font-mono text-[13px] break-all">{appDir}</td>
              </tr>
              <tr>
                <td className="pr-3 text-subtle">Bản sao lưu trên máy chủ</td>
                <td className="font-mono text-[13px] break-all">{backupDir}</td>
              </tr>
              <tr>
                <td className="pr-3 text-subtle">Bản sao lưu trên ổ cứng ngoài</td>
                <td className="font-mono text-[13px] break-all">{ext || "(chưa khai báo)"}</td>
              </tr>
              <tr>
                <td className="pr-3 text-subtle">Cơ sở dữ liệu chính</td>
                <td className="font-mono text-[13px]">{main}</td>
              </tr>
              <tr>
                <td className="pr-3 text-subtle">Cơ sở dữ liệu để thử</td>
                <td className="font-mono text-[13px]">{trial}</td>
              </tr>
              <tr>
                <td className="pr-3 text-subtle">Bản gần nhất lúc in</td>
                <td>
                  {status.lastOkAt
                    ? formatDateTime(status.lastOkAt, s["day.timezone"])
                    : "(chưa có)"}
                  {status.lastOkFile ? (
                    <div className="font-mono text-[12px] break-all text-subtle">
                      {status.lastOkFile}
                    </div>
                  ) : null}
                </td>
              </tr>
            </tbody>
          </table>

          <p className="mt-4 rounded-ctl border border-gold-100 bg-gold-50 px-3 py-2 text-sm text-gold-900 print:border-ink">
            Khôi phục <b>ghi đè toàn bộ</b> dữ liệu đang có bằng dữ liệu trong file sao lưu. Đơn bán
            sau giờ sao lưu sẽ mất, cần nhập lại bằng tay. Lệnh khôi phục tự sao lưu dữ liệu đang có
            trước khi ghi đè, nên làm sai vẫn lấy lại được.
          </p>

          <ol className="mt-5 flex flex-col gap-5">
            <Step n={1} title="Báo mọi người ngừng bán">
              Ghi tay các đơn đang phục vụ để nhập lại sau khi khôi phục.
            </Step>
            <Step n={2} title="Chọn file sao lưu">
              Dùng bản mới nhất trên máy chủ. Máy chủ hỏng ổ cứng thì cắm ổ cứng ngoài và lấy file
              trong thư mục ổ ngoài ở trên. Máy chủ hỏng hẳn thì cài máy mới theo docs/VAN-HANH.md
              mục 1 (chép cả tệp <code>.env</code> cũ nếu còn), rồi làm tiếp từ bước 3. Mở cửa sổ
              dòng lệnh (macOS: Terminal; Windows: PowerShell) trong thư mục phần mềm và xem các bản
              đang có:
              <Cmd>{`cd "${appDir}"\npnpm restore`}</Cmd>
            </Step>
            <Step n={3} title="Dừng phần mềm">
              <div className="mt-1 grid gap-x-4 md:grid-cols-3 print:grid-cols-3">
                <div>
                  macOS
                  <Cmd>sudo launchctl bootout system/vn.poscrm.server</Cmd>
                </div>
                <div>
                  Windows (PowerShell quản trị)
                  <Cmd>Stop-ScheduledTask -TaskName PosCRM</Cmd>
                </div>
                <div>
                  Linux
                  <Cmd>sudo systemctl stop poscrm</Cmd>
                </div>
              </div>
            </Step>
            <Step n={4} title="Thử khôi phục vào cơ sở dữ liệu thử">
              Lệnh kiểm tra file có trọn vẹn không trước khi nạp. File hỏng thì chọn bản cũ hơn.
              <Cmd>{`pnpm restore -- "${file}" --db ${trial} --yes`}</Cmd>
              Lệnh in ra số đơn hàng, số ca và giờ đơn mới nhất. Đối chiếu với sổ sách; khớp thì làm
              bước 5.
            </Step>
            <Step n={5} title="Khôi phục vào cơ sở dữ liệu chính">
              <Cmd>{`pnpm restore -- "${file}" --db ${main} --yes`}</Cmd>
              Dữ liệu cũ được lưu trước thành file có chữ <code>truoc-khoi-phuc</code> trong thư mục
              sao lưu trên máy chủ. Sau đó chạy lệnh dưới để bổ sung phần còn thiếu nếu bản sao được
              tạo trước lần cập nhật phần mềm gần nhất. Đã đủ thì lệnh không đổi gì.
              <Cmd>pnpm db:deploy</Cmd>
            </Step>
            <Step n={6} title="Chạy lại phần mềm và kiểm tra">
              <div className="mt-1 grid gap-x-4 md:grid-cols-3 print:grid-cols-3">
                <div>
                  macOS
                  <Cmd>
                    sudo launchctl bootstrap system /Library/LaunchDaemons/vn.poscrm.server.plist
                  </Cmd>
                </div>
                <div>
                  Windows
                  <Cmd>Start-ScheduledTask -TaskName PosCRM</Cmd>
                </div>
                <div>
                  Linux
                  <Cmd>sudo systemctl start poscrm</Cmd>
                </div>
              </div>
              Đăng nhập bằng tài khoản chủ quán, xem Hóa đơn và ca, báo cáo ngày gần nhất có đủ
              không. Nhập lại các đơn ghi tay ở bước 1.
            </Step>
          </ol>
          <p className="mt-5 text-sm text-subtle">
            Thiếu <code>--yes</code> thì lệnh từ chối chạy để tránh gõ nhầm. Gặp lỗi thì chụp màn
            hình dòng lệnh, gọi người cài đặt; không xóa thư mục sao lưu.
          </p>
        </Card>
      </div>
    </BranchScope>
  );
}
