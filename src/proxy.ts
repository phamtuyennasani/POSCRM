import { qrAttendanceEnabled } from "@/modules/staff/clock-config";
import { NextResponse, type NextRequest } from "next/server";
import { allowedPath, clientIp, limit, limitKey, zone } from "@/modules/access/zone";
import { createHmac, timingSafeEqual } from "node:crypto";

export function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname,
    host = req.headers.get("host") ?? "";
  const area = zone(host);
  const deny = () => new NextResponse(null, { status: 404 });
  if (!allowedPath(area, path, req.method)) return deny();
  if (path === "/cham-ca" && !qrAttendanceEnabled()) return deny();
  if (
    area === "lan" &&
    (req.headers.has("cf-connecting-ip") ||
      req.headers.has("x-pos-external") ||
      req.headers.has("x-pos-edge"))
  )
    return deny();
  if (area !== "lan") {
    const secret = process.env.POS_EDGE_SECRET;
    if (
      !secret ||
      secret.length < 32 ||
      req.headers.get("x-pos-edge") !== secret ||
      req.headers.get("x-forwarded-proto") !== "https"
    )
      return deny();
  }
  const publicPage =
    [
      "/dang-nhap",
      "/khoa-man-hinh",
      "/cham-ca",
      "/dat-mon",
      "/khach",
      "/tu-xa",
      "/favicon.ico",
      "/manifest.webmanifest",
      "/icon",
      "/apple-icon",
    ].includes(path) ||
    path.startsWith("/_next/") ||
    path.startsWith("/icon.");
  if (area === "remote" && !publicPage && path !== "/api/remote/login") {
    const sid = req.cookies.get("poscrm_sid")?.value,
      proof = req.cookies.get("poscrm_remote")?.value ?? "";
    const valid =
      sid &&
      process.env.APP_SECRET &&
      /^[0-9a-f]{64}$/.test(proof) &&
      timingSafeEqual(
        Buffer.from(proof, "hex"),
        createHmac("sha256", process.env.APP_SECRET)
          .update("remote:" + sid)
          .digest(),
      );
    if (!valid)
      return path.startsWith("/api/")
        ? new NextResponse(null, { status: 401 })
        : NextResponse.redirect(new URL("https://" + host + "/tu-xa"));
    if (req.headers.has("authorization")) return deny();
  }
  if (
    (path === "/api/auth/login" || path === "/api/remote/login") &&
    !limit(
      "auth:" + area + ":" + limitKey(clientIp((name) => req.headers.get(name))),
      // Cả quán ra internet bằng một địa chỉ nên tên miền của quán cần rộng hơn trang báo cáo từ xa.
      area === "lan" ? 120 : area === "staff" ? 40 : 10,
    )
  )
    return NextResponse.json({ error: { message: "Thử lại sau một phút" } }, { status: 429 });
  if (!publicPage && !path.startsWith("/api/") && !req.cookies.get("poscrm_sid")?.value) {
    if (area === "staff") return NextResponse.redirect("https://" + host + "/dang-nhap");
    const url = req.nextUrl.clone();
    url.pathname = "/dang-nhap";
    url.search = "";
    return NextResponse.redirect(url);
  }
  const res = NextResponse.next();
  // Tệp tĩnh có mã băm trong tên. Trình duyệt giữ lại được thì mở trang qua internet mới nhanh.
  if (path.startsWith("/_next/static/")) return res;
  if (
    area !== "lan" ||
    path.startsWith("/api/guest") ||
    path.startsWith("/api/auth/") ||
    path === "/khoa-man-hinh" ||
    path === "/dang-nhap" ||
    path === "/cham-ca" ||
    path === "/api/clock" ||
    path === "/khach" ||
    path === "/dat-mon" ||
    path === "/api/storefront"
  ) {
    res.headers.set("Referrer-Policy", "no-referrer");
    res.headers.set("X-Frame-Options", "DENY");
    res.headers.set("Cache-Control", "private, no-store");
  }
  return res;
}
export const config = { matcher: ["/:path*"] };
