import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { getCatalog } from "@/modules/menu/catalog";

// Thực đơn cho màn gọi món (thu ngân; ứng dụng phục vụ GĐ7 dùng chung).
export const GET = api({ anyOf: [P.ORDER, P.MENU] }, async ({ req, user }) => {
  const lang = new URL(req.url).searchParams.get("lang") ?? "vi";
  return getCatalog(user.branchId, lang);
});
