import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { listenerCount } from "@/modules/realtime/bus";

// Kiểm tra sức khỏe (0.11.2): máy chủ, cơ sở dữ liệu, hàng đợi. Không cần đăng nhập, không lộ dữ liệu.
export const dynamic = "force-dynamic";

export async function GET() {
  const started = Date.now();
  let db: "ok" | "error" = "ok";
  let queue: {
    pending: number;
    retrying: number;
    failed: number;
    oldestPendingMinutes: number | null;
  } | null = null;
  try {
    await prisma.$queryRaw`SELECT 1`;
    const [pending, retrying, failed, oldest] = await Promise.all([
      prisma.outboxJob.count({ where: { status: "PENDING" } }),
      prisma.outboxJob.count({ where: { status: "RETRYING" } }),
      prisma.outboxJob.count({ where: { status: "FAILED" } }),
      prisma.outboxJob.findFirst({
        where: { status: { in: ["PENDING", "RETRYING"] } },
        orderBy: { createdAt: "asc" },
      }),
    ]);
    queue = {
      pending,
      retrying,
      failed,
      oldestPendingMinutes: oldest
        ? Math.round((Date.now() - oldest.createdAt.getTime()) / 60_000)
        : null,
    };
  } catch {
    db = "error";
  }
  const ok = db === "ok";
  return NextResponse.json(
    {
      status: ok ? "ok" : "error",
      server: "ok",
      db,
      queue,
      liveConnections: listenerCount(),
      uptimeSeconds: Math.round(process.uptime()),
      responseMs: Date.now() - started,
      time: new Date().toISOString(),
    },
    { status: ok ? 200 : 503 },
  );
}
