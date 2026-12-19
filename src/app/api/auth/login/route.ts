import { NextResponse } from "next/server";
import { z } from "zod";
import { publicApi, readJson } from "@/server/api";
import { metaFromRequest } from "@/server/auth";
import { login } from "@/modules/auth/login";
import { SESSION_COOKIE, revokeSession, findSession } from "@/modules/auth/session";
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
  const previous = await findSession(meta.token);
  const result = await login({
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
  const isApp = req.headers.get("x-client") === "app";
  const res = NextResponse.json({
    user: { id: result.user.id, name: result.user.displayName, roleName: result.role.name },
    home: me ? homePathFor(me.grants) : "/",
    // Ứng dụng phục vụ (GĐ7) không dùng cookie nên nhận mã phiên trong nội dung trả về.
    token: isApp ? result.token : undefined,
    expiresAt: result.session.expiresAt,
  });
  res.cookies.set(SESSION_COOKIE, result.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: false, // máy chủ tại quán chạy http trong wifi nội bộ (KE-HOACH mục 3)
    path: "/",
    expires: result.session.expiresAt,
  });
  return res;
});
