import { describe, expect, it } from "vitest";
import { auxiliaryDatabaseUrl, databaseUrl, isLoopbackHost, mariadbConfig } from "@/lib/db-config";
import { dbParts } from "@/modules/system/backup-core";

const fields = {
  DB_CONNECTION: "mysql",
  DB_HOST: "localhost",
  DB_PORT: "3307",
  DB_DATABASE: "poscrm_dev",
  DB_USERNAME: "quan@server",
  DB_PASSWORD: "  p@ss:#/%?+&= $x  ",
  DB_TEST_DATABASE: "poscrm_test",
  DB_SHADOW_DATABASE: "poscrm_shadow",
};

describe("cấu hình rời trong .env", () => {
  it("mọi công cụ đọc đúng máy chủ, cổng và mật khẩu có ký tự đặc biệt", () => {
    const url = databaseUrl(fields);
    const expected = {
      host: "localhost",
      database: "poscrm_dev",
      user: fields.DB_USERNAME,
      password: fields.DB_PASSWORD,
    };
    expect(mariadbConfig(url)).toMatchObject({ ...expected, port: 3307 });
    expect(dbParts(url)).toEqual({ ...expected, port: "3307" });
    expect(new URL(url).search).toBe("");
    expect(new URL(url).hash).toBe("");
  });

  it("đọc mật khẩu chứa dấu đô la giống nhau qua Next.js và dotenv", () => {
    expect(databaseUrl({ ...fields, DB_PASSWORD: "a\\$b" })).toBe(
      databaseUrl({ ...fields, DB_PASSWORD: "a$b" }),
    );
  });

  it("hỗ trợ mật khẩu trống, cổng mặc định và địa chỉ IPv6", () => {
    const vars = { DB_USERNAME: "quan", DB_DATABASE: "poscrm", DB_PASSWORD: "" };
    expect(mariadbConfig(databaseUrl(vars))).toMatchObject({
      host: "localhost",
      port: 3306,
      password: "",
    });
    for (const host of ["::1", "[::1]"]) {
      expect(mariadbConfig(databaseUrl({ ...vars, DB_HOST: host }))).toMatchObject({
        host: "::1",
        allowPublicKeyRetrieval: true,
      });
    }
  });

  it("chặn cấu hình sai mà không đưa mật khẩu vào thông báo lỗi", () => {
    for (const [key, value] of [
      ["DB_CONNECTION", "sqlite"],
      ["DB_PORT", "65536"],
      ["DB_PORT", "0"],
      ["DB_PORT", "33abc"],
      ["DB_HOST", "localhost:3306"],
      ["DB_HOST", ""],
      ["DB_DATABASE", "abc/another"],
      ["DB_USERNAME", " "],
    ]) {
      const run = () => databaseUrl({ ...fields, [key]: value });
      expect(run).toThrow(key);
      expect(run).not.toThrow(fields.DB_PASSWORD);
    }
  });

  it("dùng chung tài khoản cho cơ sở dữ liệu tạm và kiểm thử, chặn trùng đích chính", () => {
    const conn = mariadbConfig(databaseUrl(fields));
    for (const kind of ["test", "shadow"] as const) {
      const key = kind === "test" ? "DB_TEST_DATABASE" : "DB_SHADOW_DATABASE";
      expect(mariadbConfig(auxiliaryDatabaseUrl(kind, fields)!)).toEqual({
        ...conn,
        database: fields[key],
      });
      expect(() => auxiliaryDatabaseUrl(kind, { ...fields, [key]: "POSCRM_DEV" })).toThrow(key);
      expect(auxiliaryDatabaseUrl(kind, { ...fields, [key]: "" })).toBeUndefined();
    }
  });

  it("giữ cấu hình URL cũ và cho phép tiến trình kiểm thử chọn máy chủ riêng", () => {
    const legacy = {
      DATABASE_URL: "mysql://a:b@127.0.0.1:3306/quan",
      TEST_DATABASE_URL: "mysql://a:b@localhost:3310/quan_test",
    };
    expect(databaseUrl(legacy)).toBe(legacy.DATABASE_URL);
    expect(databaseUrl({ ...fields, ...legacy })).toBe(legacy.DATABASE_URL);
    expect(auxiliaryDatabaseUrl("test", legacy)).toBe(legacy.TEST_DATABASE_URL);
  });
});

describe("cấu hình kết nối MySQL", () => {
  it("tách đúng chuỗi kết nối, giải mã ký tự đặc biệt trong mật khẩu", () => {
    const c = mariadbConfig("mysql://quan:p%40ss%3Aw0rd@127.0.0.1:3307/poscrm");
    expect(c).toMatchObject({
      host: "127.0.0.1",
      port: 3307,
      user: "quan",
      password: "p@ss:w0rd",
      database: "poscrm",
      timezone: "Z",
    });
    expect(mariadbConfig("mysql://a:b@localhost/x").port).toBe(3306);
  });

  it("MySQL cùng máy thì cho xin khóa công khai để kết nối lại được sau khi MySQL khởi động lại", () => {
    for (const url of [
      "mysql://a:b@127.0.0.1:3306/x",
      "mysql://a:b@localhost/x",
      "mysql://a:b@[::1]:3306/x",
    ]) {
      expect(mariadbConfig(url).allowPublicKeyRetrieval).toBe(true);
    }
  });

  it("MySQL ở máy khác thì không xin khóa qua mạng", () => {
    for (const url of [
      "mysql://a:b@192.168.1.10/x",
      "mysql://a:b@db.example.com/x",
      "mysql://a:b@127.0.0.1.evil.com/x",
    ]) {
      expect(mariadbConfig(url).allowPublicKeyRetrieval).toBe(false);
    }
    expect(isLoopbackHost("localhost.example.com")).toBe(false);
  });
});
