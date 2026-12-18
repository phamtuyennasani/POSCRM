import "server-only";
import { forbidden } from "@/lib/errors";
import { hasFull, P } from "@/modules/auth/permissions";
import type { SessionUser } from "@/modules/auth/session";

/** Đối soát app (2.7.4, quyết định 84): cần quyền xem báo cáo của cả quán, "chỉ ca của mình" không đủ. */
export function requireFullReport(user: SessionUser) {
  if (!hasFull(user.grants, P.REPORT))
    throw forbidden("Đối soát app cần quyền xem báo cáo của cả quán");
}
