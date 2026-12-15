// Khôi phục cơ sở dữ liệu từ file sao lưu (0.11.1, 1B.7.2). Xem docs/VAN-HANH.md mục 6 trước khi dùng.
//   pnpm restore                                   xem các bản sao lưu đang có
//   pnpm restore -- <file.sql.gz> --db <tên> --yes  khôi phục vào cơ sở dữ liệu <tên>
// Lệnh tự kiểm tra file trọn vẹn, tự tạo cơ sở dữ liệu nếu chưa có, và nếu ghi đè cơ sở dữ liệu
// chính thì tự sao lưu dữ liệu đang có trước.
import "dotenv/config";
import { existsSync } from "node:fs";
import path from "node:path";
import { dbParts, listBackups, restoreFromBackup } from "../src/modules/system/backup-core";

function kb(bytes: number) {
  return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("vi-VN")} KB`;
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Thiếu DATABASE_URL trong .env");
  const backupDir = path.resolve(process.env.BACKUP_DIR ?? "./backups");
  const args = process.argv.slice(2).filter((a) => a !== "--");
  const file = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--db");
  const dbIdx = args.indexOf("--db");
  const target = dbIdx >= 0 ? args[dbIdx + 1] : undefined;
  const main = dbParts(url).database;

  if (!file) {
    const list = await listBackups(backupDir);
    console.log(`Các bản sao lưu trong ${backupDir} (mới nhất ở trên):`);
    for (const b of list.slice(0, 15))
      console.log(`  ${b.name}  ${b.createdAt.toLocaleString("vi-VN")}  ${kb(b.bytes)}`);
    if (!list.length)
      console.log("  (chưa có bản nào; bản trên ổ cứng ngoài thì ghi đường dẫn đầy đủ)");
    console.log(`\nCơ sở dữ liệu chính: ${main}`);
    console.log("Khôi phục: pnpm restore -- <đường dẫn file> --db <tên cơ sở dữ liệu> --yes");
    return;
  }
  if (!existsSync(file)) throw new Error(`Không thấy file ${file}`);
  if (!target) throw new Error("Thiếu --db <tên cơ sở dữ liệu đích>");
  if (!args.includes("--yes")) {
    throw new Error(`Lệnh này ghi đè toàn bộ dữ liệu của "${target}". Thêm --yes nếu chắc chắn.`);
  }
  console.log(`Khôi phục ${file} vào ${target}${target === main ? " (cơ sở dữ liệu chính)" : ""}`);
  const r = await restoreFromBackup({
    url,
    target,
    file,
    backupDir,
    log: (l) => console.log(`- ${l}`),
  });
  console.log("\nKhôi phục xong. Đối chiếu với sổ sách của quán:");
  console.log(`  Đơn hàng: ${r.summary.orders.toLocaleString("vi-VN")}`);
  console.log(`  Ca: ${r.summary.shifts.toLocaleString("vi-VN")}`);
  console.log(`  Người dùng: ${r.summary.users}`);
  console.log(
    `  Đơn mới nhất tạo lúc: ${r.summary.lastOrderAt ? new Date(r.summary.lastOrderAt).toLocaleString("vi-VN") : "(chưa có đơn)"}`,
  );
  if (r.safety) console.log(`\nDữ liệu trước khi khôi phục đã lưu ở ${r.safety.file}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
