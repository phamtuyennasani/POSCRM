import { NextResponse, type NextRequest } from "next/server";

// Chưa có cookie phiên thì chuyển về màn đăng nhập. Việc kiểm tra phiên thật sự
// (hết hạn, bị khóa, quyền) làm ở từng trang và từng API phía máy chủ.
export function proxy(req: NextRequest) {
  if (!req.cookies.get("poscrm_sid")?.value) {
    const url = req.nextUrl.clone();
    url.pathname = "/dang-nhap";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|dang-nhap|manifest.webmanifest|icon|apple-icon).*)",
  ],
};
