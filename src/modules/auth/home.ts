import { isAdmin, isPosOnly, P, type Grants } from "./permissions";

// /phuc-vu là tên màn hình trong Flutter. Không có trang web cho vai trò này.
export function homePathFor({
  roleCode,
  grants,
}: {
  roleCode: string | null;
  grants: Grants;
}): string {
  if (isAdmin(roleCode)) return "/quan-ly";
  if (roleCode === "WAITER") return grants[P.ORDER] ? "/phuc-vu" : "/khong-co-quyen";
  if (roleCode === "KITCHEN") return grants[P.KITCHEN] ? "/bep" : "/khong-co-quyen";
  if (grants[P.ORDER]) return "/thu-ngan";
  if (!isPosOnly(roleCode) && grants[P.KITCHEN]) return "/bep";
  return "/khong-co-quyen";
}
