import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { voidCashTransaction } from "@/modules/shifts/shifts";
import { voidCashSchema } from "@/modules/shifts/shared";
import { authorizeWithManager } from "@/server/orders-api";

// Hủy phiếu thu chi lập nhầm khi ca chưa kết: cần quyền hoàn tiền, thu ngân cần PIN quản lý.
export const DELETE = api<{ id: string }>(
  { permission: P.PAYMENT },
  async ({ req, user, meta, actor, params }) => {
    const input = await readJson(req, voidCashSchema);
    const approvedBy = await authorizeWithManager({ req, user, meta }, P.REFUND);
    return voidCashTransaction(actor, params.id, input.reason, approvedBy);
  },
);
