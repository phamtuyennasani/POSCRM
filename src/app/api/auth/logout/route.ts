import { NextResponse } from "next/server";
import { LOCK_COOKIE, lockHint } from "@/modules/auth/screen-lock";
import { zone } from "@/modules/access/zone";
import { publicApi } from "@/server/api";
import { metaFromRequest, requestCookie } from "@/server/auth";
import { lockDuty } from "@/modules/auth/duty";
import {
  SESSION_COOKIE,
  findSession,
  revokeSession,
  isAppToken,
  findLockedDuty,
} from "@/modules/auth/session";
import { writeAudit } from "@/modules/audit/audit";
import { secureCookie } from "@/server/session-cookie";
import { deviceApproved } from "@/server/device";
import { prisma } from "@/lib/db";

export const POST = publicApi(async ({ req }) => {
  const meta = metaFromRequest(req);
  const host = req.headers.get("host") ?? "";
  const remote = zone(host) === "remote";
  // Màn khóa có tên nhân viên nên máy chưa duyệt (chủ quán vào bằng mật khẩu) khóa là đăng xuất hẳn.
  const wantsLock =
    !remote && new URL(req.url).searchParams.get("lock") === "1" && (await deviceApproved(req));
  const user = await findSession(meta.token);
  const locked = wantsLock && user?.dutyManager ? await lockDuty(user, meta) : null;
  if (!user && !isAppToken(meta.token)) {
    const oldLock = await findLockedDuty(requestCookie(req, LOCK_COOKIE));
    if (oldLock) await revokeSession(oldLock.sessionId);
  }
  if (user && !locked) {
    await revokeSession(user.sessionId);
    await writeAudit(
      prisma,
      {
        branchId: user.branchId,
        userId: user.userId,
        userName: user.displayName,
        deviceName: meta.deviceName,
        ip: meta.ip,
      },
      {
        action: "auth.logout",
        entityType: "user",
        entityId: user.userId,
        entityLabel: user.roleName,
      },
    );
  }
  const res = remote
    ? NextResponse.redirect(new URL("https://" + host + "/tu-xa"), 303)
    : NextResponse.json({ ok: true });
  if (remote) res.cookies.delete("poscrm_remote");
  if (!isAppToken(meta.token)) {
    res.cookies.delete(SESSION_COOKIE);
    if (user && wantsLock) {
      res.cookies.set(LOCK_COOKIE, locked?.token ?? lockHint(user), {
        httpOnly: true,
        sameSite: "lax",
        secure: secureCookie(req),
        path: "/",
        expires: user.expiresAt,
      });
    } else res.cookies.delete(LOCK_COOKIE);
  }
  return res;
});
