import "server-only";
import { z } from "zod";
import { databaseUrl } from "./db-config";

// Kiểm tra biến môi trường khi máy chủ khởi động (0.1.7).
// Thiếu hoặc sai thì dừng ngay với thông báo rõ, không chạy nửa vời.
const schema = z.object({
  DATABASE_URL: z.string().startsWith("mysql://", "DATABASE_URL phải bắt đầu bằng mysql://"),
  APP_SECRET: z.string().min(32, "APP_SECRET phải dài ít nhất 32 ký tự"),
  APP_TIMEZONE: z.string().default("Asia/Ho_Chi_Minh"),
  BACKUP_DIR: z.string().default("./backups"),
  PRINT_DRY_RUN_DIR: z.string().optional(),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse({ ...process.env, DATABASE_URL: databaseUrl() });
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`);
    throw new Error(`Cấu hình .env chưa đúng:\n${lines.join("\n")}\nXem mẫu trong .env.example`);
  }
  cached = parsed.data;
  return cached;
}
