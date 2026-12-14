// Khôi phục cơ sở dữ liệu từ file sao lưu.
// Cách dùng: pnpm restore -- <file.sql.gz> --db <tên-cơ-sở-dữ-liệu-đích> --yes
// Ghi đè toàn bộ dữ liệu của cơ sở dữ liệu đích. Xem docs/VAN-HANH.md trước khi dùng.
import "dotenv/config";
import { existsSync } from "node:fs";
import { restoreDatabase } from "../src/modules/system/backup-core";

async function main() {
  const args = process.argv.slice(2).filter((a) => a !== "--");
  const file = args.find((a) => !a.startsWith("--"));
  const dbIdx = args.indexOf("--db");
  const target = dbIdx >= 0 ? args[dbIdx + 1] : undefined;
  if (!file || !existsSync(file)) throw new Error("Chưa chỉ file sao lưu hoặc file không tồn tại");
  if (!target) throw new Error("Thiếu --db <tên cơ sở dữ liệu đích>");
  if (!args.includes("--yes")) {
    throw new Error(`Lệnh này ghi đè toàn bộ dữ liệu của "${target}". Thêm --yes nếu chắc chắn.`);
  }
  const base = new URL(process.env.DATABASE_URL!);
  base.pathname = `/${target}`;
  console.log(`Đang khôi phục ${file} vào ${target}...`);
  await restoreDatabase(base.toString(), file);
  console.log("Khôi phục xong.");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
