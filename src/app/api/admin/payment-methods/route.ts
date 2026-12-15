import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { listPaymentMethods } from "@/modules/payments/methods";

// Hình thức thanh toán của quán (1B.3.4), ở trang Cài đặt chung, thẻ "Thanh toán"
export const GET = api({ permission: P.SYSTEM }, async ({ actor }) => ({
  methods: await listPaymentMethods(actor.branchId),
}));
