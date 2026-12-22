import "server-only";
import type { NextResponse } from "next/server";
import { zoneOf } from "@/modules/access/zone";
import {
  approvedDevice,
  DEVICE_KEY_COOKIE,
  isDeviceKey,
  newDeviceKey,
} from "@/modules/auth/devices";
import { isAppRequest, requestCookie } from "./auth";
import { secureCookie } from "./session-cookie";

// Đọc và cấp khóa máy cho một yêu cầu (8A.3).

/** Chỉ khi vào bằng tên miền thì máy mới phải được duyệt. */
export function deviceRequired(req: Request) {
  return zoneOf(req) === "staff";
}

export function deviceKeyOf(req: Request) {
  const key = isAppRequest(req)
    ? req.headers.get("x-device-key")
    : requestCookie(req, DEVICE_KEY_COOKIE);
  return isDeviceKey(key) ? key : null;
}

/** true khi máy được dùng PIN và được xem tên nhân viên. */
export async function deviceApproved(req: Request) {
  return !deviceRequired(req) || !!(await approvedDevice(deviceKeyOf(req)));
}

/** Trình duyệt chưa có khóa thì cấp mới. Cookie sống 400 ngày, dài nhất trình duyệt cho phép. */
export function keepDeviceKey(req: Request, res: NextResponse, key: string) {
  if (isAppRequest(req)) return res;
  res.cookies.set(DEVICE_KEY_COOKIE, key, {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookie(req),
    path: "/",
    maxAge: 400 * 86_400,
  });
  return res;
}

export { newDeviceKey };
