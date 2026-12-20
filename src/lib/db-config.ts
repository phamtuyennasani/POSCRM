/**
 * Cấu hình kết nối MySQL dùng chung cho phần mềm, dữ liệu mẫu và kiểm thử.
 * Không đánh dấu "server-only" để seed và kiểm thử (chạy ngoài Next.js) dùng được.
 */

import { isIP } from "node:net";

type DbEnv = Record<string, string | undefined>;

function databaseName(value: string | undefined, key: string) {
  const name = value?.trim();
  if (!name || !/^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$/.test(name)) {
    throw new Error(
      `Kiểm tra ${key} trong .env. Tên cơ sở dữ liệu cần 1–64 chữ, số, dấu gạch ngang hoặc gạch dưới.`,
    );
  }
  return name;
}

/** Giữ URL do máy chủ hoặc tiến trình kiểm thử truyền trực tiếp để tương thích bản cũ. */
export function databaseUrl(vars: DbEnv = process.env): string {
  if (vars.DATABASE_URL) return vars.DATABASE_URL;
  if ((vars.DB_CONNECTION ?? "mysql").trim().toLowerCase() !== "mysql") {
    throw new Error("DB_CONNECTION trong .env phải là mysql.");
  }
  const host = (vars.DB_HOST ?? "localhost").trim();
  const port = (vars.DB_PORT ?? "3306").trim();
  const user = vars.DB_USERNAME?.trim();
  const database = databaseName(vars.DB_DATABASE, "DB_DATABASE");
  if (!user) throw new Error("Thiếu DB_USERNAME trong .env.");
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error("DB_PORT trong .env phải là số nguyên từ 1 đến 65535.");
  }
  const address = host.replace(/^\[(.*)\]$/, "$1");
  const ipv6 = isIP(address) === 6;
  if (!ipv6 && !/^[a-z0-9_][a-z0-9_.-]*$/i.test(host)) {
    throw new Error("DB_HOST trong .env chỉ gồm tên máy hoặc IP. Điền cổng vào DB_PORT.");
  }
  // Đọc mật khẩu nguyên văn, cả khoảng trắng và ký tự như @, #, /, %.
  // Next.js đã giải nghĩa \$ trong .env. dotenv của các lệnh Prisma và sao lưu giữ nguyên dấu gạch chéo.
  const password = encodeURIComponent((vars.DB_PASSWORD ?? "").replaceAll("\\$", "$"));
  return `mysql://${encodeURIComponent(user)}:${password}@${ipv6 ? "[" + address + "]" : host}:${port}/${database}`;
}

/** Dùng chung thông tin đăng nhập. Không tự chọn cơ sở dữ liệu tạm khi chưa khai báo. */
export function auxiliaryDatabaseUrl(kind: "test" | "shadow", vars: DbEnv = process.env) {
  const test = kind === "test";
  const key = test ? "DB_TEST_DATABASE" : "DB_SHADOW_DATABASE";
  const legacy = test ? vars.TEST_DATABASE_URL : vars.SHADOW_DATABASE_URL;
  if (!legacy && !vars[key]?.trim()) return undefined;
  const main = new URL(databaseUrl(vars));
  const url = new URL(legacy || main.href);
  if (!legacy) url.pathname = "/" + databaseName(vars[key], key);
  if (url.pathname.toLowerCase() === main.pathname.toLowerCase()) {
    throw new Error(`${key} phải khác cơ sở dữ liệu chính.`);
  }
  return url.href;
}

/** MySQL nằm ngay trên máy này: 127.x.x.x, localhost hoặc ::1. */
export function isLoopbackHost(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  return h === "localhost" || h === "::1" || /^127(\.\d{1,3}){3}$/.test(h);
}

/** Đổi chuỗi mysql://user:pass@host:port/db thành cấu hình cho trình kết nối mariadb. */
export function mariadbConfig(url: string) {
  const u = new URL(url);
  return {
    host: u.hostname.replace(/^\[|\]$/g, ""),
    port: u.port ? Number(u.port) : 3306,
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, ""),
    // Giờ lưu trong cơ sở dữ liệu là UTC; đổi sang giờ quán khi hiển thị.
    timezone: "Z",
    // Sau khi MySQL khởi động lại (mất điện, khởi động lại máy chủ), lần đăng nhập đầu tiên
    // phải gửi mật khẩu đã mã hóa bằng khóa công khai của MySQL. Không cho xin khóa thì
    // phần mềm không kết nối được ("RSA public key is not available client side").
    // Chỉ bật khi MySQL nằm cùng máy: kết nối không đi qua mạng nên không ai chen giữa
    // đánh tráo khóa được. MySQL ở máy khác thì phải dùng kết nối mã hóa (TLS).
    allowPublicKeyRetrieval: isLoopbackHost(u.hostname),
  };
}
