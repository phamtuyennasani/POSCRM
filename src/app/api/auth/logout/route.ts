import { NextResponse } from "next/server";
import { zone } from "@/modules/access/zone";
import { publicApi } from "@/server/api";
import { metaFromRequest } from "@/server/auth";
import { SESSION_COOKIE, findSession, revokeSession } from "@/modules/auth/session";
import { writeAudit } from "@/modules/audit/audit";
import { prisma } from "@/lib/db";

export const POST = publicApi(async ({ req }) => {
  const meta = metaFromRequest(req);
  const user = await findSession(meta.token);
  if (user) {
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
  const host = req.headers.get("host") ?? "";
  const remote = zone(host) === "remote";
  const res = remote
    ? NextResponse.redirect(new URL("https://" + host + "/tu-xa"), 303)
    : NextResponse.json({ ok: true });
  if (remote) res.cookies.delete("poscrm_remote");
  res.cookies.delete(SESSION_COOKIE);
  return res;
});
