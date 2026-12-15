import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { correctionSchema, createCorrection } from "@/modules/einvoice/admin";

// Thay thế, điều chỉnh, hủy hóa đơn đã phát hành (2.1.10): quyền hoàn tiền, thu ngân cần PIN quản lý.
export const POST = api<{ id: string }>(
  { permission: P.REFUND },
  async ({ req, actor, auth, params }) =>
    createCorrection(
      actor,
      auth?.approvedBy ?? null,
      params.id,
      await readJson(req, correctionSchema),
    ),
);
