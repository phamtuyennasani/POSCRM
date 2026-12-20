import { requireQrAttendance } from "@/modules/staff/clock-config";
import { api } from "@/server/api";
import { P, hasFull } from "@/modules/auth/permissions";
import { forbidden } from "@/lib/errors";
import { isLocal } from "@/modules/access/zone";
import { openPhoto } from "@/modules/staff/clock-photo";
import { writeAudit } from "@/modules/audit/audit";
import { prisma } from "@/lib/db";
export const GET = api<{ id: string }>(
  { permission: P.SYSTEM },
  async ({ user, actor, params, req }) => {
    requireQrAttendance();
    if (!isLocal(req) || !hasFull(user.grants, P.SYSTEM)) throw forbidden();
    const image = await openPhoto(user.branchId, params.id);
    await writeAudit(prisma, actor, {
      action: "staff.photo_view",
      entityType: "clock_proof",
      entityId: params.id,
      sensitive: true,
    });
    return new Response(image, {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Resource-Policy": "same-origin",
        "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
      },
    });
  },
);
