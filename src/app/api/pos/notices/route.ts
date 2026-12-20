import { serviceReceipts } from "@/modules/payments/requests";
import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { listNotices } from "@/modules/notifications/notifications";

// Thông báo từ bếp trên thu ngân (2.5.2, quyết định 65): trong ngày bán hàng, mới nhất trước
export const GET = api({ permission: P.ORDER }, async ({ actor, user }) => {
  const now = new Date();
  const [notices, receipts] = await Promise.all([
    listNotices(actor.branchId, now),
    user.roleCode === "WAITER" ? serviceReceipts(actor.branchId, user.userId) : [],
  ]);
  return { now: now.toISOString(), notices: [...receipts, ...notices] };
});
