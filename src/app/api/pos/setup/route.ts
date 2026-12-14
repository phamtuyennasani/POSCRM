import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { getPosSetup } from "@/modules/orders/pos-setup";

// Dữ liệu dựng màn thu ngân, ứng dụng phục vụ: nhân viên, món tự thêm, lý do hủy, máy in
export const GET = api({ permission: P.ORDER }, async ({ actor }) => getPosSetup(actor.branchId));
