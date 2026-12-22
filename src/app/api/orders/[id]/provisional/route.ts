import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { ruleViolation } from "@/lib/errors";
import { counterOutput } from "@/modules/printing/receipt-printer";
import { printProvisional } from "@/modules/payments/payments";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
import { versionOnly } from "@/server/orders-api";
import { isAppRequest } from "@/server/auth";

// In tạm tính (1B.3.2): tự gửi bếp món chưa gửi, đếm số lần in, kèm mã VietQR đúng số tiền.
export const POST = api<{ id: string }>({ permission: P.ORDER }, async ({ req, actor, params }) => {
  const input = await readJson(req, versionOnly);
  // Hộp thoại in chỉ có trên máy thu ngân: báo cho phục vụ biết thay vì ghi một lần in không ra giấy.
  if (isAppRequest(req) && (await counterOutput(actor.branchId)).via === "browser")
    throw ruleViolation(
      "Quán đang in tạm tính tại máy thu ngân. Gửi yêu cầu thanh toán để thu ngân in cho bàn này.",
    );
  return printProvisional(actor, params.id, input.version ?? null, idempotencyKeyFrom(req));
});
