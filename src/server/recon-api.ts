import "server-only";
import { forbidden } from "@/lib/errors";
import { hasFull, P } from "@/modules/auth/permissions";
import type { SessionUser } from "@/modules/auth/session";

/**
 * Đối soát app (2.7.4, quyết định 84), báo cáo vận hành (2.10, quyết định 93): cần quyền xem báo cáo
 * của cả quán, "chỉ ca của mình" không đủ.
 */
export function requireFullReport(user: SessionUser, what = "Đối soát app") {
  if (!hasFull(user.grants, P.REPORT)) throw forbidden(`${what} cần quyền xem báo cáo của cả quán`);
}
