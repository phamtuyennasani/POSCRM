// Đếm dữ liệu để so hai máy khi chuyển nhà (8A.9): pnpm doi-chieu
// Dừng phần mềm trước khi chạy. Chạy ở máy cũ và máy mới, hai "Mã đối chiếu" giống nhau là khớp hết.
import "dotenv/config";
import { databaseUrl } from "../src/lib/db-config";
import { dbParts, reconcile } from "../src/modules/system/backup-core";

async function main() {
  const url = databaseUrl();
  const { lines, code } = await reconcile(url);
  console.log(`Cơ sở dữ liệu ${dbParts(url).database}:`);
  for (const l of lines)
    console.log(`  ${l.label}: ${l.value.toLocaleString("vi-VN")}${l.money ? "đ" : ""}`);
  console.log(`\nMã đối chiếu: ${code}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
