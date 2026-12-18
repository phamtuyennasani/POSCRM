import "server-only";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "@/generated/prisma/client";
import { mariadbConfig } from "./db-config";
import { env } from "./env";

export function createPrisma(url: string) {
  const adapter = new PrismaMariaDb({ ...mariadbConfig(url), connectionLimit: 10 });
  return new PrismaClient({ adapter });
}

const globalForPrisma = globalThis as unknown as { __poscrmPrisma?: PrismaClient };

export const prisma: PrismaClient =
  globalForPrisma.__poscrmPrisma ?? createPrisma(env().DATABASE_URL);

if (env().NODE_ENV !== "production") globalForPrisma.__poscrmPrisma = prisma;

export type Db = PrismaClient;
export type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

/** Lỗi khóa tạm của MySQL (khóa chéo, chờ khóa quá lâu): thử lại cả giao dịch là an toàn. */
function isRetryableLockError(e: unknown): boolean {
  const text = String((e as { message?: string })?.message ?? "");
  return /\b(1213|1205)\b|Deadlock found|Lock wait timeout/i.test(text);
}

/**
 * Chạy một giao dịch, tự thử lại tối đa 4 lần nếu MySQL báo khóa chéo.
 * Mọi thao tác ghi nghiệp vụ nên đi qua hàm này.
 *
 * Mức cô lập READ COMMITTED: khóa dòng xong (SELECT ... FOR UPDATE, lockOrder) thì các lệnh đọc sau đó
 * thấy dữ liệu máy khác vừa ghi. Mặc định của MySQL (REPEATABLE READ) đọc theo ảnh chụp từ lệnh đọc đầu
 * tiên, nên hai máy gọi món cùng lúc vào một đơn thì máy sau tính tổng tiền thiếu món của máy trước.
 */
export async function transaction<T>(
  fn: (tx: Tx) => Promise<T>,
  opts?: { timeout?: number },
): Promise<T> {
  let attempt = 0;
  for (;;) {
    try {
      return await prisma.$transaction(fn, {
        timeout: opts?.timeout ?? 15_000,
        maxWait: 10_000,
        isolationLevel: "ReadCommitted",
      });
    } catch (e) {
      attempt += 1;
      if (attempt >= 5 || !isRetryableLockError(e)) throw e;
      await new Promise((r) => setTimeout(r, 15 * attempt + Math.random() * 30));
    }
  }
}
