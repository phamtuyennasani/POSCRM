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
