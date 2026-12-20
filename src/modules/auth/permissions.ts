// Danh mục khả năng (quyền), khai báo một chỗ duy nhất (0.3.5, KE-HOACH mục 5.6).
// Quyền được cấu hình ở trang Vai trò, quyền trong phạm vi cho phép của vai trò.
// File này dùng chung cho máy chủ và giao diện (không chứa bí mật).

export type Scope = "ALL" | "OWN" | "APPROVAL";

export interface PermissionDef {
  code: string;
  label: string;
  group: "Bán hàng" | "Bếp" | "Quản lý" | "Hệ thống";
  /** Các phạm vi được phép chọn ngoài "ALL". */
  scopes: Scope[];
}

export const P = {
  ORDER: "order.manage",
  PAYMENT: "payment.collect",
  VOID_DISCOUNT: "order.void_discount",
  PRICE_EDIT: "order.price_edit",
  REFUND: "payment.refund",
  DRAWER_OPEN: "cash.drawer_open",
  KITCHEN: "kitchen.update",
  MENU: "menu.manage",
  INVENTORY: "inventory.manage",
  REPORT: "report.view",
  CUSTOMER: "customer.manage",
  SYSTEM: "system.manage",
  PAYROLL: "payroll.view",
  EXPORT: "data.export",
} as const;

export type PermissionCode = (typeof P)[keyof typeof P];

export const PERMISSIONS: PermissionDef[] = [
  { code: P.ORDER, label: "Gọi món, gửi bếp", group: "Bán hàng", scopes: [] },
  { code: P.PAYMENT, label: "Thu tiền, mở và kết ca", group: "Bán hàng", scopes: [] },
  {
    code: P.VOID_DISCOUNT,
    label: "Hủy món đã gửi bếp, giảm giá",
    group: "Bán hàng",
    scopes: ["APPROVAL"],
  },
  {
    code: P.PRICE_EDIT,
    label: "Sửa giá món tại thu ngân",
    group: "Bán hàng",
    scopes: ["APPROVAL"],
  },
  { code: P.REFUND, label: "Hoàn tiền, hủy đơn đã trả", group: "Bán hàng", scopes: ["APPROVAL"] },
  {
    code: P.DRAWER_OPEN,
    label: "Mở két không có giao dịch",
    group: "Bán hàng",
    scopes: ["APPROVAL"],
  },
  { code: P.KITCHEN, label: "Cập nhật trạng thái món, báo hết món", group: "Bếp", scopes: [] },
  { code: P.MENU, label: "Sửa thực đơn, giá, bàn", group: "Quản lý", scopes: [] },
  { code: P.INVENTORY, label: "Kho, nhập hàng", group: "Quản lý", scopes: [] },
  { code: P.REPORT, label: "Báo cáo doanh thu, lãi lỗ", group: "Quản lý", scopes: ["OWN"] },
  { code: P.CUSTOMER, label: "Khách hàng, khuyến mại", group: "Quản lý", scopes: [] },
  { code: P.SYSTEM, label: "Nhân viên, phân quyền, cài đặt", group: "Hệ thống", scopes: [] },
  { code: P.PAYROLL, label: "Xem lương", group: "Hệ thống", scopes: [] },
  { code: P.EXPORT, label: "Xuất toàn bộ dữ liệu", group: "Hệ thống", scopes: [] },
];

export const PERMISSION_CODES = new Set<string>(PERMISSIONS.map((p) => p.code));

export const SCOPE_LABEL: Record<Scope, string> = {
  ALL: "Được làm",
  OWN: "chỉ ca của mình",
  APPROVAL: "cần PIN quản lý",
};

export type RoleCode = "OWNER" | "MANAGER" | "CASHIER" | "WAITER" | "KITCHEN";

/** Bộ quyền mặc định của 5 vai trò, theo bảng ở KE-HOACH mục 5.6. */
export const DEFAULT_ROLES: Record<
  RoleCode,
  { name: string; grants: Partial<Record<PermissionCode, Scope>> }
> = {
  OWNER: {
    name: "Chủ quán",
    grants: Object.fromEntries(PERMISSIONS.map((p) => [p.code, "ALL"])) as Record<
      PermissionCode,
      Scope
    >,
  },
  MANAGER: {
    name: "Quản lý",
    grants: {
      [P.ORDER]: "ALL",
      [P.PAYMENT]: "ALL",
      [P.VOID_DISCOUNT]: "ALL",
      [P.PRICE_EDIT]: "ALL",
      [P.REFUND]: "ALL",
      [P.DRAWER_OPEN]: "ALL",
    },
  },
  CASHIER: {
    name: "Thu ngân",
    grants: {
      [P.ORDER]: "ALL",
      [P.PAYMENT]: "ALL",
      [P.VOID_DISCOUNT]: "APPROVAL",
      [P.PRICE_EDIT]: "APPROVAL",
      [P.DRAWER_OPEN]: "APPROVAL",
    },
  },
  WAITER: { name: "Phục vụ", grants: { [P.ORDER]: "ALL" } },
  KITCHEN: { name: "Bếp", grants: { [P.KITCHEN]: "ALL" } },
};

export type Grants = Record<string, Scope>;

// Dùng mã vai trò của chi nhánh hiện tại, độc lập với tên hiển thị và quyền cũ trong CSDL.
export const ADMIN_CODES = ["OWNER", "ADMIN"];
export function isAdmin(roleCode: string | null) {
  return roleCode !== null && ADMIN_CODES.includes(roleCode);
}

export function canLeadShift(roleCode: string | null) {
  return isAdmin(roleCode) || roleCode === "MANAGER";
}

export function isPosOnly(roleCode: string | null) {
  return roleCode === "CASHIER" || roleCode === "MANAGER";
}

const salesPermissions = new Set(
  PERMISSIONS.filter((p) => p.group === "Bán hàng").map((p) => p.code),
);

export function roleAllowsPermission(roleCode: string | null, permission: string) {
  if (isAdmin(roleCode)) return true;
  if (permission === P.KITCHEN) return roleCode === "KITCHEN" || roleCode === null;
  return salesPermissions.has(permission);
}

export function effectivePermissions<T extends { permission: string }>(role: {
  code: string | null;
  permissions: T[];
}) {
  return role.permissions.filter((p) => roleAllowsPermission(role.code, p.permission));
}

/** Trả về phạm vi người dùng có với một quyền, hoặc null nếu không có. */
export function scopeOf(grants: Grants, code: string): Scope | null {
  return grants[code] ?? null;
}

export function hasFull(grants: Grants, code: string): boolean {
  return grants[code] === "ALL";
}

/** Có thể bấm nút (được làm ngay hoặc được làm khi có PIN quản lý). */
export function canAttempt(grants: Grants, code: string): boolean {
  return grants[code] != null;
}
