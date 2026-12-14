import { P, type Grants } from "./permissions";

// Trang chủ theo vai trò (0.8.1): người quản trị hệ thống (chủ quán) vào trang Quản lý,
// người bán hàng vào màn thu ngân, bếp vào màn bếp. Từ trang Quản lý có nút mở màn thu ngân.
export function homePathFor(grants: Grants): string {
  if (grants[P.SYSTEM] === "ALL") return "/quan-ly";
  if (grants[P.PAYMENT] || grants[P.ORDER]) return "/thu-ngan";
  if (grants[P.KITCHEN]) return "/bep";
  if (grants[P.SYSTEM] || grants[P.MENU] || grants[P.REPORT]) return "/quan-ly";
  return "/khong-co-quyen";
}
