import { auxiliaryDatabaseUrl } from "../../src/lib/db-config";

// Dùng cùng phép kiểm tra trước khi chuyển cấu trúc và trước khi mỗi nhóm kiểm thử nạp Prisma.
export function testDatabases() {
  const test = auxiliaryDatabaseUrl("test");
  if (!test || !/^\/[A-Za-z0-9_-]+_test$/.test(new URL(test).pathname)) {
    throw new Error("DB_TEST_DATABASE phải có tên kết thúc bằng _test.");
  }
  const shadow = auxiliaryDatabaseUrl("shadow");
  if (shadow && !/^\/[A-Za-z0-9_-]+_shadow$/.test(new URL(shadow).pathname)) {
    throw new Error("Dùng DB_SHADOW_DATABASE riêng có tên kết thúc bằng _shadow để thử khôi phục.");
  }
  return { test, shadow };
}
