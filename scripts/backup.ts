// Sao lưu cơ sở dữ liệu ra file: pnpm backup
import "dotenv/config";
import { backupDatabase, pruneBackups } from "../src/modules/system/backup-core";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Thiếu DATABASE_URL trong .env");
  const dir = process.env.BACKUP_DIR ?? "./backups";
  const r = await backupDatabase(url, dir, "thu-cong");
  const removed = await pruneBackups(dir, 30);
  console.log(
    `Đã sao lưu: ${r.file} (${(r.bytes / 1024).toFixed(0)} KB, ${r.seconds} giây). Xóa ${removed.length} bản cũ.`,
  );
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
