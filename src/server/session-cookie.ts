import "server-only";
import { type NextResponse } from "next/server";
import { zoneOf } from "@/modules/access/zone";
import { LOCK_COOKIE } from "@/modules/auth/screen-lock";
import { SESSION_COOKIE } from "@/modules/auth/session";

/** Trong mạng quán chạy HTTP nên không bật được; vào bằng tên miền thì cookie chỉ đi qua HTTPS (8A.1). */
export function secureCookie(req: Request) {
  return zoneOf(req) !== "lan";
}

export function setSessionCookie(
  req: Request,
  res: NextResponse,
  session: { token: string; expiresAt: Date },
) {
  res.cookies.delete(LOCK_COOKIE);
  res.cookies.set(SESSION_COOKIE, session.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookie(req),
    path: "/",
    expires: session.expiresAt,
  });
  return res;
}
