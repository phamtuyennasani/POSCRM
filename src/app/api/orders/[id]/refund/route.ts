import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { refundBasis } from "@/modules/refunds/refunds";

// Dữ liệu hộp thoại hoàn tiền của một hóa đơn (2.2.2): món còn hoàn được, hình thức, phiếu đã lập.
export const GET = api<{ id: string }>({ anyOf: [P.REFUND] }, async ({ user, params }) =>
  refundBasis(user.branchId, params.id),
);
