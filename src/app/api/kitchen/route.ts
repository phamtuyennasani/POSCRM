import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { kitchenBoard } from "@/modules/kitchen/board";

// Dữ liệu màn hình bếp (2.3): món đang làm, chờ mang ra, báo hủy, báo chuyển bàn.
export const GET = api({ permission: P.KITCHEN }, async ({ user }) => kitchenBoard(user.branchId));
