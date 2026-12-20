import { qrAttendanceEnabled } from "@/modules/staff/clock-config";
import { NextResponse } from "next/server";
import { z } from "zod";
import { publicApi, readJson } from "@/server/api";
import { isAppRequest, metaFromRequest, requestCookie } from "@/server/auth";
import { setSessionCookie } from "@/server/session-cookie";
import { unlockDuty } from "@/modules/auth/duty";
import { login } from "@/modules/auth/login";
import {
  DUTY_LOCK_PREFIX,
  revokeSession,
  findSession,
  isAppToken,
  findLockedDuty,
} from "@/modules/auth/session";
import { forbidden, unauthorized } from "@/lib/errors";
import { LOCK_COOKIE } from "@/modules/auth/screen-lock";
import { homePathFor } from "@/modules/auth/home";

const schema = z.object({
  userId: z.string().length(26).optional(),
  branchId: z.string().length(26).optional(),
  branchCode: z.string().trim().toUpperCase().min(1).max(10).optional(),
  username: z.string().min(1).max(50).optional(),
  secret: z.string().min(1).max(128),
  deviceName: z.string().max(100).optional(),
});

export const POST = publicApi(async ({ req }) => {
  const body = await readJson(req, schema);
  const meta = metaFromRequest(req);
  // Đổi người dùng nhanh: phiên cũ trên thiết bị này bị thu hồi.
  const isApp = isAppRequest(req);
  const previous = isApp === isAppToken(meta.token) ? await findSession(meta.token) : null;
  if (previous?.dutyManager)
    throw forbidden("Hãy dùng mục Thu ngân trực ca để đổi người hoặc đăng xuất trước.");
  const lock = !isApp && requestCookie(req, LOCK_COOKIE);
  if (lock && !body.userId && (await findLockedDuty(lock)))
    throw forbidden("Quầy đang khóa. Hãy mở khóa bằng tài khoản đang trực hoặc Quản lý.");
  if (lock && lock.startsWith(DUTY_LOCK_PREFIX) && body.userId) {
    const restored = await unlockDuty(lock, meta, body);
    const me = await findSession(restored.token);
    if (!me) throw unauthorized();
    return setSessionCookie(
      NextResponse.json({
        user: { id: me.userId, name: me.displayName, roleName: me.roleName, roleCode: me.roleCode },
        home: homePathFor(me),
        expiresAt: restored.expiresAt,
      }),
      restored,
    );
  }
  const result = await login({
    client: isApp ? "app" : "web",
    branchId: body.branchId,
    branchCode: body.branchCode,
    userId: body.userId,
    username: body.username,
    secret: body.secret,
    deviceName: body.deviceName ?? meta.deviceName,
    userAgent: meta.userAgent,
    ip: meta.ip,
  });
  if (previous) await revokeSession(previous.sessionId);
  const me = await findSession(result.token);
  if (!me) throw unauthorized();
  const res = NextResponse.json({
    user: {
      id: result.user.id,
      username: me.username,
      qrAttendanceEnabled: isApp && qrAttendanceEnabled(),
      name: result.user.displayName,
      roleName: result.role.name,
      roleCode: result.role.code,
      branchName: me.branchName,
      branchId: me.branchId,
    },
    home: homePathFor(me),
    // Ứng dụng phục vụ (GĐ7) không dùng cookie nên nhận mã phiên trong nội dung trả về.
    token: isApp ? result.token : undefined,
    expiresAt: result.session.expiresAt,
  });
  if (isApp) return res;
  return setSessionCookie(res, { token: result.token, expiresAt: result.session.expiresAt });
});
