import "dotenv/config";
import { testDatabases } from "./databases";

// Chỉ trỏ ứng dụng và các lệnh phụ của tiến trình thử nghiệm tới dữ liệu thử.
const { test, shadow } = testDatabases();
process.env.DATABASE_URL = test;
process.env.TEST_DATABASE_URL = test;
if (shadow) process.env.SHADOW_DATABASE_URL = shadow;
(process.env as Record<string, string>).NODE_ENV = "test";
