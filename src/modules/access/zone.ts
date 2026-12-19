// Chỉ các địa chỉ nội bộ được phục vụ toàn bộ POS. Cổng Internet phải giữ Host gốc.
import { isIP } from "node:net";
export function zone(
  host: string,
  guest = process.env.POS_GUEST_HOST,
  remote = process.env.POS_REPORT_HOST,
) {
  const h = host.trim().toLowerCase().replace(/:\d+$/, "");
  if (h === guest?.toLowerCase()) return "guest";
  if (h === remote?.toLowerCase()) return "remote";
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
export function isLocal(req: Request) {
  return (
    zone(req.headers.get("host") || new URL(req.url).host) === "lan" &&
    !req.headers.has("cf-connecting-ip") &&
    !req.headers.has("forwarded") &&
    !req.headers.has("x-pos-edge") &&
    !req.headers.has("x-pos-external")
  );
}
export function limit(key: string, max: number, ttl = 60000, now = Date.now()) {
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
const buckets = new Map<string, { until: number; count: number }>();
export function remotePassword(s: string) {
  return (
    s.length >= 12 && /[a-z]/.test(s) && /[A-Z]/.test(s) && /\d/.test(s) && /[^A-Za-z0-9]/.test(s)
  );
}
export function allowedPath(area: ReturnType<typeof zone>, path: string, method: string) {
  if (area === "unknown") return false;
  if (area === "lan") return true;
  if (path.startsWith("/_next/static/") || path === "/favicon.ico" || path === "/icon.svg")
    return true;
  if (area === "guest") return ["/khach", "/api/guest", "/api/credit"].includes(path);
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
