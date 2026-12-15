import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { kitchenProducts } from "@/modules/kitchen/board";

// Bảng "Báo hết món" và "Ẩn món khỏi màn bếp" (2.3.6, 2.3.8).
export const GET = api({ permission: P.KITCHEN }, async ({ user }) =>
  kitchenProducts(user.branchId),
);
