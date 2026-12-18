import "server-only";
import { createHash } from "node:crypto";
import { prisma, transaction, type Tx } from "@/lib/db";
import { Prisma, type IdempotencyKey } from "@/generated/prisma/client";
import { conflict } from "@/lib/errors";
import type { AuditActor } from "@/modules/audit/audit";

// Mã chống trùng (KE-HOACH nguyên tắc 8, 1A.4.12): máy gửi kèm mã ngẫu nhiên cho mỗi lần bấm.
// Bấm hai lần, mạng chập chờn gửi lại: lần sau trả lại đúng kết quả lần đầu, không làm lại.
// Mã được giữ ngay đầu giao dịch, nên hai lệnh trùng gửi cùng lúc thì lệnh sau phải chờ lệnh trước.

export function idempotencyKeyFrom(req: Request): string | null {
  const k = req.headers.get("idempotency-key");
  return k && /^[A-Za-z0-9_-]{8,100}$/.test(k) ? k : null;
}

export async function runIdempotent<T>(
  key: string | null | undefined,
  actor: Pick<AuditActor, "branchId" | "userId">,
  scope: string,
  request: object,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  if (!key) return transaction(fn);
  const { branchId, userId } = actor;
  // Chỉ lưu mã băm sau khi kiểm tra đầu vào. Thứ tự khóa JSON không đổi ý nghĩa lệnh.
  const canonical = JSON.stringify({ userId, request }, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  );
  const requestHash = createHash("sha256").update(canonical).digest("hex");
  function replay(row: IdempotencyKey): T {
    // Mã cũ không có requestHash cũng không thể xác nhận là cùng giao dịch.
    if (row.branchId !== branchId || row.scope !== scope || row.requestHash !== requestHash)
      throw conflict(
        "Mã chống trùng đã dùng cho yêu cầu khác. Kiểm tra giao dịch trước khi thử lại.",
      );
    return row.response as T;
  }
  const done = await prisma.idempotencyKey.findUnique({ where: { key } });
  if (done) return replay(done);
  try {
    return await transaction(async (tx) => {
      await tx.idempotencyKey.create({ data: { key, branchId, scope, requestHash, response: {} } });
      const result = await fn(tx);
      await tx.idempotencyKey.update({
        where: { key },
        data: { response: (result ?? {}) as never },
      });
      return result;
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const row = await prisma.idempotencyKey.findUnique({ where: { key } });
      if (row) return replay(row);
    }
    throw e;
  }
}
