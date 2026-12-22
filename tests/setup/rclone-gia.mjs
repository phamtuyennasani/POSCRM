#!/usr/bin/env node
// Giả lập rclone cho kiểm thử: "kho:thu-muc" là thư mục trong RCLONE_GIA. Có file "mat-mang" thì báo lỗi mạng.
import { copyFileSync, existsSync, mkdirSync, readdirSync, unlinkSync } from "node:fs";
import path from "node:path";

const root = process.env.RCLONE_GIA;
const args = process.argv
  .slice(2)
  .filter((a, i, all) => !a.startsWith("--") && all[i - 1] !== "--retries");
const at = (p) => (p.startsWith("kho:") ? path.join(root, p.slice(4)) : p);
if (existsSync(path.join(root, "mat-mang"))) {
  console.error("Failed to copy: dial tcp: lookup kho: no such host");
  process.exit(1);
}
const [cmd, a, b] = args;
if (cmd === "lsf") {
  if (!existsSync(at(a))) process.exit(3);
  for (const n of readdirSync(at(a))) console.log(n);
} else if (cmd === "copyto") {
  mkdirSync(path.dirname(at(b)), { recursive: true });
  copyFileSync(at(a), at(b));
} else if (cmd === "deletefile") unlinkSync(at(a));
else process.exit(1);
