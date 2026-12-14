import "dotenv/config";

// Kiểm thử luôn chạy trên cơ sở dữ liệu riêng poscrm_test, không bao giờ đụng poscrm_dev.
if (!process.env.TEST_DATABASE_URL) throw new Error("Thiếu TEST_DATABASE_URL trong .env");
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
(process.env as Record<string, string>).NODE_ENV = "test";
