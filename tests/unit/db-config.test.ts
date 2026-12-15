import { describe, expect, it } from "vitest";
import { isLoopbackHost, mariadbConfig } from "@/lib/db-config";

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
