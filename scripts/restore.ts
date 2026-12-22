// Khôi phục cơ sở dữ liệu từ file sao lưu (0.11.1, 1B.7.2). Xem docs/VAN-HANH.md mục 6 trước khi dùng.
//   pnpm restore                                   xem các bản sao lưu đang có
//   pnpm restore -- <file.sql.gz> --db <tên> --yes  khôi phục vào cơ sở dữ liệu <tên>
//   pnpm restore -- --ngoai                         xem các bản đang giữ ngoài VPS (8A.6)
//   pnpm restore -- ngoai:<tên bản> --db <tên> --yes  tải bản đó về, giải mã rồi khôi phục
// File .enc đã mã hóa thì lệnh tự giải mã bằng BACKUP_KEY trong .env.
// Lệnh tự kiểm tra file trọn vẹn, tự tạo cơ sở dữ liệu nếu chưa có, và nếu ghi đè cơ sở dữ liệu
// chính thì tự sao lưu dữ liệu đang có trước.
import "dotenv/config";
import { databaseUrl } from "../src/lib/db-config";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import {
  dbParts,
  listBackups,
  reconcile,
  restoreFromBackup,
} from "../src/modules/system/backup-core";
import {
  fetchOffsite,
  listOffsite,
  offsiteConfig,
  openBackup,
  SEALED,
} from "../src/modules/system/backup-offsite";

function kb(bytes: number) {
  return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("vi-VN")} KB`;
}

async function main() {
  const url = databaseUrl();
  const backupDir = path.resolve(process.env.BACKUP_DIR ?? "./backups");
  const args = process.argv.slice(2).filter((a) => a !== "--");
  let file = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--db");
  const dbIdx = args.indexOf("--db");
  const target = dbIdx >= 0 ? args[dbIdx + 1] : undefined;
  const main = dbParts(url).database;

  if (args.includes("--ngoai")) {
    const config = offsiteConfig();
    if (!config) throw new Error("Chưa khai báo BACKUP_REMOTE và BACKUP_KEY trong .env");
    const names = await listOffsite(config);
    console.log(`Các bản đang giữ ngoài VPS (mới nhất ở trên):`);
    for (const n of names.slice(0, 15)) console.log(`  ${n}`);
    if (!names.length) console.log("  (chưa có bản nào)");
    console.log("\nKhôi phục: pnpm restore -- ngoai:<tên bản> --db <tên cơ sở dữ liệu> --yes");
    return;
  }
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
  const remote = file.startsWith("ngoai:") ? file.slice("ngoai:".length) : null;
  if (!remote && !existsSync(file)) throw new Error(`Không thấy file ${file}`);
  if (!target) throw new Error("Thiếu --db <tên cơ sở dữ liệu đích>");
  if (!args.includes("--yes")) {
    throw new Error(`Lệnh này ghi đè toàn bộ dữ liệu của "${target}". Thêm --yes nếu chắc chắn.`);
  }
  if (remote) {
    const config = offsiteConfig();
    if (!config) throw new Error("Chưa khai báo BACKUP_REMOTE và BACKUP_KEY trong .env");
    await mkdir(backupDir, { recursive: true });
    console.log(`- Tải ${remote} về và giải mã...`);
    file = await fetchOffsite(config, remote, backupDir);
  } else if (file.endsWith(SEALED)) {
    const plain = path.join(backupDir, path.basename(file, SEALED));
    await mkdir(backupDir, { recursive: true });
    await openBackup(file, plain, process.env.BACKUP_KEY?.trim() ?? "");
    file = plain;
  }
  console.log(`Khôi phục ${file} vào ${target}${target === main ? " (cơ sở dữ liệu chính)" : ""}`);
  const r = await restoreFromBackup({
    url,
    target,
    file,
    backupDir,
    log: (l) => console.log(`- ${l}`),
  });
  console.log(
    "\nKhôi phục xong. Đối chiếu với sổ sách của quán, hoặc với pnpm doi-chieu ở máy cũ:",
  );
  const at = new URL(url);
  at.pathname = `/${target}`;
  const check = await reconcile(at.toString()).catch(() => null); // bản sao quá cũ có thể thiếu bảng
  for (const l of check?.lines ?? [])
    console.log(`  ${l.label}: ${l.value.toLocaleString("vi-VN")}${l.money ? "đ" : ""}`);
  if (check) console.log(`  Mã đối chiếu: ${check.code}`);
  console.log(
    `  Đơn mới nhất tạo lúc: ${r.summary.lastOrderAt ? new Date(r.summary.lastOrderAt).toLocaleString("vi-VN") : "(chưa có đơn)"}`,
  );
  if (r.safety) console.log(`\nDữ liệu trước khi khôi phục đã lưu ở ${r.safety.file}`);
  if (target === main)
    console.log(
      "\nTrước khi mở lại phần mềm, chạy: pnpm db:deploy (bổ sung phần còn thiếu nếu bản sao được tạo trước lần cập nhật gần nhất; đã đủ thì lệnh không đổi gì).",
    );
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
