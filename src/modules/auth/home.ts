import { P, type Grants } from "./permissions";

// Trang chủ theo vai trò (0.8.1).
export function homePathFor(grants: Grants): string {
  if (grants[P.PAYMENT] || grants[P.ORDER]) return "/thu-ngan";
  if (grants[P.KITCHEN]) return "/bep";
  if (grants[P.SYSTEM] || grants[P.MENU] || grants[P.REPORT]) return "/quan-ly";
  return "/khong-co-quyen";
}
