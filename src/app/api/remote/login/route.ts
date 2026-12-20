import { createHmac } from "node:crypto";
import { z } from "zod";
import { NextResponse } from "next/server";
import { publicApi, readJson } from "@/server/api";
import { metaFromRequest } from "@/server/auth";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { forbidden, unauthorized } from "@/lib/errors";
import { zone, remotePassword, limit } from "@/modules/access/zone";
import { checkCredentials, defaultBranch } from "@/modules/auth/login";
import { createSession, SESSION_COOKIE } from "@/modules/auth/session";
import { P } from "@/modules/auth/permissions";
import { writeAudit } from "@/modules/audit/audit";
export const POST = publicApi(async ({ req }) => {
  if (zone(req.headers.get("host") ?? "") !== "remote") throw forbidden();
  const { username, secret } = await readJson(
    req,
    z.object({ username: z.string().trim().min(1).max(50), secret: z.string().min(1).max(128) }),
  );
  const { id: branchId } = await defaultBranch(),
    { ip, userAgent } = metaFromRequest(req);
  try {
    if (!remotePassword(secret) || !limit("remote:" + ip, 10)) throw forbidden();
    const { user } = await checkCredentials(
      { branchId, username, secret },
      { purpose: "login", deviceName: "Báo cáo từ xa", ip },
    );
    if (
      user.loginMethod !== "PASSWORD" ||
      !(await prisma.userBranchRole.count({
        where: {
          branchId,
          userId: user.id,
          role: {
            branchId,
            deletedAt: null,
            code: { in: ["OWNER", "ADMIN"] },
            permissions: { some: { permission: P.REPORT, scope: "ALL" } },
          },
        },
      }))
    )
      throw forbidden();
    const { token, session } = await createSession({
      branchId,
      userId: user.id,
      hours: 2,
      ip,
      userAgent,
      deviceName: "Báo cáo từ xa",
    });
    await writeAudit(
      prisma,
      { branchId, userId: user.id, userName: user.displayName, ip },
      { action: "remote.login", entityType: "session", entityId: session.id, sensitive: true },
    );
    const res = NextResponse.json({ ok: true });
    const attrs = {
      sameSite: "strict" as const,
      secure: true,
      httpOnly: true,
      path: "/",
      expires: session.expiresAt,
    };
    res.cookies.set(SESSION_COOKIE, token, attrs);
    res.cookies.set(
      "poscrm_remote",
      createHmac("sha256", env().APP_SECRET)
        .update("remote:" + token)
        .digest("hex"),
      attrs,
    );
    return res;
  } catch {
    await writeAudit(
      prisma,
      { branchId, userId: null, userName: null, ip },
      { action: "remote.denied", entityType: "user", sensitive: true },
    );
    throw unauthorized("Không thể đăng nhập báo cáo từ xa");
  }
});
