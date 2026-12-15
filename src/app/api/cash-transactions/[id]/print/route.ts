import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { reprintVoucher } from "@/modules/shifts/shifts";

// In lại phiếu thu, phiếu chi (không mở két).
export const POST = api<{ id: string }>({ permission: P.PAYMENT }, async ({ actor, params }) =>
  reprintVoucher(actor, params.id),
);
