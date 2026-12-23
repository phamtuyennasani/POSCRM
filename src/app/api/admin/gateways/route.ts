import { api, readJson } from "@/server/api";
import { hasFull, P } from "@/modules/auth/permissions";
import {
  gatewaySchema,
  gatewaySettings,
  gatewaySwitchSchema,
  saveGateway,
  switchGateway,
} from "@/modules/payments/gateways";

// Các cổng báo tiền về của chi nhánh đang làm việc, ở Cài đặt chung → Thanh toán (5.6.7, 5.6.9)
export const GET = api({ permission: P.SYSTEM }, async ({ actor }) =>
  gatewaySettings(actor.branchId),
);

// Lưu tài khoản và khóa của một cổng
export const PUT = api({ permission: P.SYSTEM }, async ({ req, user, actor }) =>
  saveGateway(
    { actor, canCollect: hasFull(user.grants, P.PAYMENT) },
    await readJson(req, gatewaySchema),
  ),
);

// Bật tắt từng cổng, tự ghi thu, chọn tài khoản trên mã QR
export const PATCH = api({ permission: P.SYSTEM }, async ({ req, user, actor }) =>
  switchGateway(
    { actor, canCollect: hasFull(user.grants, P.PAYMENT) },
    await readJson(req, gatewaySwitchSchema),
  ),
);
