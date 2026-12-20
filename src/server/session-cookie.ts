import "server-only";
import { type NextResponse } from "next/server";
import { LOCK_COOKIE } from "@/modules/auth/screen-lock";
import { SESSION_COOKIE } from "@/modules/auth/session";

export function setSessionCookie(res: NextResponse, session: { token: string; expiresAt: Date }) {
  res.cookies.delete(LOCK_COOKIE);
  res.cookies.set(SESSION_COOKIE, session.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: false, // Máy chủ tại quán chạy HTTP trong Wi-Fi nội bộ.
    path: "/",
    expires: session.expiresAt,
  });
  return res;
}
