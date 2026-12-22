// Sao lưu cơ sở dữ liệu ra file: pnpm backup
import "dotenv/config";
import { databaseUrl } from "../src/lib/db-config";
import { backupDatabase, pruneBackups } from "../src/modules/system/backup-core";
import { offsiteConfig, syncOffsite } from "../src/modules/system/backup-offsite";

async function main() {
  const url = databaseUrl();
  const dir = process.env.BACKUP_DIR ?? "./backups";
  const r = await backupDatabase(url, dir, "thu-cong");
  const removed = await pruneBackups(dir, 30);
  console.log(
    `Đã sao lưu: ${r.file} (${(r.bytes / 1024).toFixed(0)} KB, ${r.seconds} giây). Xóa ${removed.length} bản cũ.`,
  );
  const config = offsiteConfig();
  if (!config) return;
  const sent = await syncOffsite(config, dir, 30);
  console.log(
    `Đã gửi ra ngoài VPS: ${sent.sent.length} bản mới, nơi đó đang giữ ${sent.count} bản.`,
  );
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
