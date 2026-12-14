import "server-only";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "@/generated/prisma/client";
import { env } from "./env";

/** Đổi chuỗi mysql://user:pass@host:port/db thành cấu hình cho trình kết nối. */
export function parseDatabaseUrl(url: string) {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: u.port ? Number(u.port) : 3306,
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, ""),
  };
}

export function createPrisma(url: string) {
  const adapter = new PrismaMariaDb({
    ...parseDatabaseUrl(url),
    connectionLimit: 10,
    // Giờ lưu trong cơ sở dữ liệu là UTC; đổi sang giờ quán khi hiển thị.
    timezone: "Z",
  });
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
 */
export async function transaction<T>(
  fn: (tx: Tx) => Promise<T>,
  opts?: { timeout?: number },
): Promise<T> {
  let attempt = 0;
  for (;;) {
    try {
      return await prisma.$transaction(fn, { timeout: opts?.timeout ?? 15_000, maxWait: 10_000 });
    } catch (e) {
      attempt += 1;
      if (attempt >= 5 || !isRetryableLockError(e)) throw e;
      await new Promise((r) => setTimeout(r, 15 * attempt + Math.random() * 30));
    }
  }
}
