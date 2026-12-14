import "server-only";
import { prisma, transaction, type Tx } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";

// Mã chống trùng (KE-HOACH nguyên tắc 8, 1A.4.12): máy gửi kèm mã ngẫu nhiên cho mỗi lần bấm.
// Bấm hai lần, mạng chập chờn gửi lại: lần sau trả lại đúng kết quả lần đầu, không làm lại.
// Mã được giữ ngay đầu giao dịch, nên hai lệnh trùng gửi cùng lúc thì lệnh sau phải chờ lệnh trước.

export function idempotencyKeyFrom(req: Request): string | null {
  const k = req.headers.get("idempotency-key");
  return k && /^[A-Za-z0-9_-]{8,100}$/.test(k) ? k : null;
}

export async function runIdempotent<T>(
  key: string | null | undefined,
  branchId: string,
  scope: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  if (!key) return transaction(fn);
  const done = await prisma.idempotencyKey.findUnique({ where: { key } });
  if (done) return done.response as T;
  try {
    return await transaction(async (tx) => {
      await tx.idempotencyKey.create({ data: { key, branchId, scope, response: {} } });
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
      if (row) return row.response as T;
    }
    throw e;
  }
}
