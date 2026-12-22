import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { printQueue } from "@/modules/printing/delivery";

// Phiếu bị giữ lại chờ thu ngân chọn, và số phiếu đang kẹt (8B.5, 8B.8).
export const GET = api({ permission: P.ORDER }, async ({ user }) => printQueue(user.branchId));
