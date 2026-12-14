import "dotenv/config";
import { execFileSync } from "node:child_process";
import path from "node:path";
import * as mariadb from "mariadb";

// Đưa cơ sở dữ liệu kiểm thử về đúng cấu trúc mới nhất, rồi xóa sạch dữ liệu cũ.
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url || !/_test$/.test(new URL(url).pathname)) {
    throw new Error("TEST_DATABASE_URL phải trỏ tới cơ sở dữ liệu có tên kết thúc bằng _test");
  }
  // Gọi thẳng file chạy của Prisma bằng Node để chạy được cả trên Windows (không có file .bin/prisma).
  const prismaCli = path.join(process.cwd(), "node_modules", "prisma", "build", "index.js");
  execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL: url },
    stdio: "pipe",
  });
  const u = new URL(url);
  const conn = await mariadb.createConnection({
    host: u.hostname,
    port: Number(u.port || 3306),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.slice(1),
  });
  try {
    const rows: { name: string }[] = await conn.query(
      "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name <> '_prisma_migrations'",
    );
    await conn.query("SET FOREIGN_KEY_CHECKS = 0");
    for (const r of rows) await conn.query(`TRUNCATE TABLE \`${r.name}\``);
    await conn.query("SET FOREIGN_KEY_CHECKS = 1");
  } finally {
    await conn.end();
  }
}
