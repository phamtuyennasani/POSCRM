// Phân vùng theo tên máy trong địa chỉ. Cổng vào HTTPS phải giữ Host gốc.
//   lan     địa chỉ trong mạng quán (hoặc ngay trên máy chủ), dùng toàn bộ phần mềm
//   staff   tên miền của quán khi chạy trên VPS, dùng toàn bộ phần mềm, máy mới phải được duyệt (8A)
//   guest   tên miền riêng cho khách gọi món QR
//   remote  tên miền riêng chỉ xem báo cáo
import { isIP } from "node:net";
export function zone(
  host: string,
  guest = process.env.POS_GUEST_HOST,
  remote = process.env.POS_REPORT_HOST,
  staff = process.env.POS_STAFF_HOST,
) {
  const h = host.trim().toLowerCase().replace(/:\d+$/, "");
  if (h === guest?.toLowerCase()) return "guest";
  if (h === remote?.toLowerCase()) return "remote";
  if (staff && h === staff.trim().toLowerCase()) return "staff";
  if (
    h === "localhost" ||
    h === "[::1]" ||
    (isIP(h) === 4 && /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)) ||
    (process.env.POS_LAN_HOSTS?.toLowerCase()
      .split(",")
      .map((x) => x.trim())
      .includes(h) &&
      h)
  )
    return "lan";
  return "unknown";
}
export function zoneOf(req: Request) {
  return zone(req.headers.get("host") || new URL(req.url).host);
}
/** Địa chỉ https của quán khi chạy trên VPS; chạy trong mạng quán thì là null. */
export function shopOrigin() {
  const host = process.env.POS_STAFF_HOST?.trim().toLowerCase();
  return host ? "https://" + host : null;
}
/** Yêu cầu vào thẳng máy chủ, không qua tên miền của khách hay của báo cáo từ xa. */
export function atShop(req: Request) {
  return zoneOf(req) === "staff" || isLocal(req);
}
/**
 * Địa chỉ máy khách. Cổng vào ghi thêm địa chỉ thật vào cuối `X-Forwarded-For`, phần đứng trước do máy
 * khách tự gửi nên không tin được.
 */
export function clientIp(get: (name: string) => string | null) {
  return get("x-forwarded-for")?.split(",").at(-1)?.trim() || null;
}
export function isLocal(req: Request) {
  return (
    zoneOf(req) === "lan" &&
    !req.headers.has("cf-connecting-ip") &&
    !req.headers.has("forwarded") &&
    !req.headers.has("x-pos-edge") &&
    !req.headers.has("x-pos-external")
  );
}
/**
 * Phần địa chỉ dùng để đếm giới hạn. Một nhà mạng cấp cho mỗi khách cả dải IPv6 /64, đếm từng địa chỉ thì
 * đổi địa chỉ là vượt được, nên gộp theo dải.
 */
export function limitKey(ip: string | null | undefined) {
  if (!ip || isIP(ip) !== 6) return ip ?? "local";
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (v4) return v4[1];
  const [head, tail] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups =
    tail === undefined
      ? left
      : [
          ...left,
          ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"),
          ...right,
        ];
  return (
    groups
      .slice(0, 4)
      .map((g) => parseInt(g, 16).toString(16))
      .join(":") + "::/64"
  );
}
// Mỗi loại giới hạn (phần trước dấu hai chấm hoặc dấu chấm đầu tiên) có sổ đếm riêng. Ai đó làm đầy sổ xin duyệt máy thì
// sổ đăng nhập vẫn chạy.
const books = new Map<string, Map<string, { until: number; count: number }>>();
export function limit(key: string, max: number, ttl = 60000, now = Date.now()) {
  const kind = key.split(/[:.]/, 1)[0].slice(0, 20);
  const buckets = books.get(kind) ?? new Map<string, { until: number; count: number }>();
  books.set(kind, buckets);
  const old = buckets.get(key);
  if (!old || old.until <= now) {
    if (buckets.size >= 10000) {
      for (const [k, v] of buckets) if (v.until <= now) buckets.delete(k);
      if (buckets.size >= 10000) return false;
    }
    buckets.set(key, { until: now + ttl, count: 1 });
    return true;
  }
  return ++old.count <= max;
}
export function remotePassword(s: string) {
  return (
    s.length >= 12 && /[a-z]/.test(s) && /[A-Z]/.test(s) && /\d/.test(s) && /[^A-Za-z0-9]/.test(s)
  );
}
export function allowedPath(area: ReturnType<typeof zone>, path: string, method: string) {
  if (area === "unknown") return false;
  if (area === "lan" || area === "staff") return true;
  if (path.startsWith("/_next/static/") || path === "/favicon.ico" || path === "/icon.svg")
    return true;
  if (area === "guest")
    return ["/khach", "/api/guest", "/api/credit", "/api/pay2s", "/api/sepay"].includes(path);
  if (path === "/tu-xa" || path === "/api/remote/login" || path === "/api/auth/logout") return true;
  return (
    method === "GET" &&
    (path === "/quan-ly" ||
      path === "/quan-ly/bao-cao" ||
      path.startsWith("/quan-ly/bao-cao/") ||
      path.startsWith("/api/reports/") ||
      path === "/api/auth/me")
  );
}
