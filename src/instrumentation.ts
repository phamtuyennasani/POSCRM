// Chạy một lần khi máy chủ khởi động: nạp bộ xử lý việc nền và bật vòng xử lý hàng đợi (0.6.1).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { env } = await import("@/lib/env");
  env(); // kiểm tra .env ngay khi khởi động, sai thì dừng với thông báo rõ (0.1.7)
  await import("@/server/jobs");
  const { startWorker } = await import("@/modules/queue/queue");
  await startWorker();
  const { startScheduler } = await import("@/modules/system/scheduler");
  startScheduler();
  console.log("[PosCRM] hàng đợi công việc đã chạy");
}
