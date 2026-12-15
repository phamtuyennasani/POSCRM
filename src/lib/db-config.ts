/**
 * Cấu hình kết nối MySQL dùng chung cho phần mềm, dữ liệu mẫu và kiểm thử.
 * Không đánh dấu "server-only" để seed và kiểm thử (chạy ngoài Next.js) dùng được.
 */

/** MySQL nằm ngay trên máy này: 127.x.x.x, localhost hoặc ::1. */
export function isLoopbackHost(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  return h === "localhost" || h === "::1" || /^127(\.\d{1,3}){3}$/.test(h);
}

/** Đổi chuỗi mysql://user:pass@host:port/db thành cấu hình cho trình kết nối mariadb. */
export function mariadbConfig(url: string) {
  const u = new URL(url);
  return {
    host: u.hostname,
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
