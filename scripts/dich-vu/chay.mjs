// Chạy máy chủ PosCRM và tự chạy lại khi bị tắt do lỗi (1B.7.3).
// Dịch vụ của hệ điều hành (launchd, systemd, Task Scheduler) chạy file này khi bật máy:
//   node scripts/dich-vu/chay.mjs
// Ghi nhật ký vào logs/may-chu.log. Chờ 10 giây rồi chạy lại, lỗi liên tục thì chờ dần tới 1 phút.
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Khoảng chờ trước lần chạy lại thứ `failures` (đếm từ 1); chạy ổn hơn 5 phút thì tính lại từ đầu. */
export function restartDelayMs(failures) {
  return Math.min(10_000 * 2 ** Math.max(0, failures - 1), 60_000);
}
export const STABLE_MS = 5 * 60_000;

function log(line) {
  const text = `${new Date().toISOString()} ${line}\n`;
  process.stdout.write(text);
  try {
    mkdirSync(path.join(ROOT, "logs"), { recursive: true });
    appendFileSync(path.join(ROOT, "logs", "may-chu.log"), text);
  } catch {
    // không ghi được nhật ký thì vẫn chạy
  }
}

function main() {
  const port = process.env.PORT ?? "3000";
  // Trên VPS chỉ nghe nội bộ, internet phải đi qua cổng vào HTTPS (8A.1). Ở quán thì mở cho cả mạng wifi.
  const bind = process.env.POS_BIND || "0.0.0.0";
  const next = path.join(ROOT, "node_modules", "next", "dist", "bin", "next");
  let child = null;
  let stopping = false;
  let failures = 0;

  const stop = (signal) => {
    stopping = true;
    log(`Dừng máy chủ (${signal})`);
    if (child) child.kill(signal);
    else process.exit(0);
  };
  process.on("SIGTERM", () => stop("SIGTERM"));
  process.on("SIGINT", () => stop("SIGINT"));

  const start = () => {
    if (stopping) return;
    if (!existsSync(path.join(ROOT, ".next", "BUILD_ID"))) {
      failures += 1;
      const wait = restartDelayMs(failures);
      log(`Chưa có bản build. Chạy "pnpm build" trong ${ROOT}. Thử lại sau ${wait / 1000} giây`);
      setTimeout(start, wait);
      return;
    }
    const startedAt = Date.now();
    log(`Chạy máy chủ ở ${bind}:${port}`);
    child = spawn(process.execPath, [next, "start", "-H", bind, "-p", port], {
      cwd: ROOT,
      env: { ...process.env, NODE_ENV: "production" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.on("data", (d) => process.stdout.write(d));
    child.stderr.on("data", (d) => {
      process.stderr.write(d);
      log(`[lỗi] ${d.toString().trim().slice(0, 2000)}`);
    });
    child.on("exit", (code, signal) => {
      child = null;
      if (stopping) return process.exit(0);
      failures = Date.now() - startedAt > STABLE_MS ? 1 : failures + 1;
      const wait = restartDelayMs(failures);
      log(`Máy chủ dừng (mã ${code ?? signal}). Chạy lại sau ${wait / 1000} giây`);
      setTimeout(start, wait);
    });
  };
  start();
}

// Trên VPS thư mục "hien-tai" là đường dẫn tắt tới bản đang chạy nên phải so bằng đường dẫn thật.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href)
  main();
