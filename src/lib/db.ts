import "server-only";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "@/generated/prisma/client";
import { mariadbConfig } from "./db-config";
import { env } from "./env";
import { createGate } from "./gate";

// Một giao dịch giữ một kết nối và có lúc đọc thêm bằng kết nối thứ hai (ví dụ đọc cài đặt). Số giao dịch
// chạy cùng lúc phải ít hơn số kết nối, nếu không mọi giao dịch giữ một, chờ một và cả máy chủ đứng lại.
const CONNECTIONS = 20;
const MAX_TRANSACTIONS = 10;
const MAX_WAIT_MS = 10_000;

export function createPrisma(url: string) {
  const adapter = new PrismaMariaDb({ ...mariadbConfig(url), connectionLimit: CONNECTIONS });
  return new PrismaClient({ adapter });
}

const globalForPrisma = globalThis as unknown as {
  __poscrmPrisma?: PrismaClient;
  __poscrmTxGate?: ReturnType<typeof createGate>;
};

export const prisma: PrismaClient =
  globalForPrisma.__poscrmPrisma ?? createPrisma(env().DATABASE_URL);

const txGate = globalForPrisma.__poscrmTxGate ?? createGate(MAX_TRANSACTIONS, MAX_WAIT_MS);

if (env().NODE_ENV !== "production") {
  globalForPrisma.__poscrmPrisma = prisma;
  globalForPrisma.__poscrmTxGate = txGate;
}

export type Db = PrismaClient;
export type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

/**
 * Lỗi khóa tạm của MySQL (khóa chéo, chờ khóa quá lâu): thử lại cả giao dịch là an toàn.
 * Prisma đổi lỗi khóa chéo 1213 thành mã P2034 và bỏ chữ "Deadlock" khỏi thông báo nên phải xem cả mã.
 */
export function isRetryableLockError(e: unknown): boolean {
  if ((e as { code?: string })?.code === "P2034") return true;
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
 *
 * Giao dịch vượt quá số chạy cùng lúc thì chờ tới lượt. Trong `fn` chỉ ghi bằng `tx`, không gọi lồng hàm này.
 */
export async function transaction<T>(
  fn: (tx: Tx) => Promise<T>,
  opts?: { timeout?: number },
): Promise<T> {
  let attempt = 0;
  for (;;) {
    try {
      return await txGate(() =>
        prisma.$transaction(fn, {
          timeout: opts?.timeout ?? 15_000,
          maxWait: MAX_WAIT_MS,
          isolationLevel: "ReadCommitted",
        }),
      );
    } catch (e) {
      attempt += 1;
      if (attempt >= 5 || !isRetryableLockError(e)) throw e;
      await new Promise((r) => setTimeout(r, 15 * attempt + Math.random() * 30));
    }
  }
}
