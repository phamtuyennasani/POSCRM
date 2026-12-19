import { P } from "@/modules/auth/permissions";

// Menu trang Quản lý, xếp theo bộ giao diện. Mục của giai đoạn sau hiện mờ kèm nhãn giai đoạn.
export interface NavLeaf {
  label: string;
  href: string;
  permission: string;
  /** Các quyền khác cũng được vào trang này (ví dụ chỉ có quyền xuất dữ liệu). */
  alsoFor?: string[];
  /** Cần quyền đầy đủ: "chỉ ca của mình" không vào được */
  full?: boolean;
  finance?: boolean;
  owner?: boolean;
  ready: boolean;
  phase?: string;
  /** API trả về {count}: số việc của hôm nay, hiện cạnh tên mục */
  badge?: string;
}

export interface NavGroup {
  key: string;
  label: string;
  icon:
    | "dashboard"
    | "receipt"
    | "menu"
    | "store"
    | "users"
    | "box"
    | "wallet"
    | "staff"
    | "chart"
    | "gear";
  href?: string;
  permission?: string;
  ready?: boolean;
  phase?: string;
  children?: NavLeaf[];
}

export const ADMIN_NAV: NavGroup[] = [
  {
    key: "dashboard",
    label: "Tổng quan",
    icon: "dashboard",
    href: "/quan-ly",
    permission: P.REPORT,
    ready: true,
  },
  {
    key: "sales",
    label: "Bán hàng",
    icon: "receipt",
    children: [
      {
        label: "Hóa đơn và ca",
        href: "/quan-ly/hoa-don",
        permission: P.REPORT,
        ready: true,
      },
      {
        label: "Hóa đơn điện tử",
        href: "/quan-ly/hoa-don-dien-tu",
        permission: P.REPORT,
        ready: true,
      },
      {
        label: "Phiếu hoàn tiền",
        href: "/quan-ly/phieu-hoan-tien",
        permission: P.REPORT,
        ready: true,
      },
      {
        label: "Đối soát app",
        href: "/quan-ly/doi-soat-app",
        permission: P.REPORT,
        full: true,
        ready: true,
      },
    ],
  },
  {
    key: "menu",
    label: "Thực đơn",
    icon: "menu",
    children: [
      { label: "Món", href: "/quan-ly/mon", permission: P.MENU, ready: true },
      {
        label: "Nhóm món, ghi chú mẫu",
        href: "/quan-ly/nhom-mon",
        permission: P.MENU,
        ready: true,
      },
      {
        label: "Topping, lựa chọn",
        href: "/quan-ly/topping",
        permission: P.MENU,
        ready: true,
      },
      { label: "Combo", href: "/quan-ly/combo", permission: P.MENU, ready: true },
      { label: "Đặt món nội bộ", href: "/quan-ly/dat-mon", permission: P.SYSTEM, ready: true },
      { label: "Tem cân và đóng gói", href: "/quan-ly/tem-can", permission: P.MENU, ready: true },
      { label: "Ngoại tệ", href: "/quan-ly/ngoai-te", permission: P.SYSTEM, ready: true },
      { label: "Bản dịch", href: "/quan-ly/ban-dich", permission: P.MENU, ready: true },
      { label: "Tính giờ và buffet", href: "/quan-ly/dich-vu", permission: P.MENU, ready: true },
      {
        label: "Kênh bán, bảng giá",
        href: "/quan-ly/bang-gia",
        permission: P.MENU,
        ready: true,
      },
      {
        label: "Nhập từ Excel",
        href: "/quan-ly/nhap-thuc-don",
        permission: P.MENU,
        ready: true,
      },
    ],
  },
  {
    key: "store",
    label: "Quán",
    icon: "store",
    children: [
      {
        label: "Khu vực, bàn",
        href: "/quan-ly/ban",
        permission: P.MENU,
        ready: true,
      },
      {
        label: "Khu chế biến, máy in",
        href: "/quan-ly/khu-che-bien",
        permission: P.MENU,
        ready: true,
      },
      { label: "Gọi món bằng QR", href: "/quan-ly/goi-mon-qr", permission: P.SYSTEM, ready: true },
      { label: "Mẫu in", href: "/quan-ly/mau-in", permission: P.MENU, ready: true },
    ],
  },
  {
    key: "customers",
    label: "Khách hàng",
    icon: "users",
    children: [
      { label: "Khách hàng", href: "/quan-ly/khach-hang", permission: P.CUSTOMER, ready: true },
      { label: "Tin nhắn", href: "/quan-ly/tin-nhan", permission: P.SYSTEM, ready: true },
      { label: "Tích điểm, hạng", href: "/quan-ly/tich-diem", permission: P.CUSTOMER, ready: true },
      { label: "Khuyến mại", href: "/quan-ly/khuyen-mai", permission: P.CUSTOMER, ready: true },
      {
        label: "Đặt bàn",
        href: "/quan-ly/dat-ban",
        permission: P.CUSTOMER,
        alsoFor: [P.PAYMENT],
        ready: true,
      },
    ],
  },
  {
    key: "stock",
    label: "Kho",
    icon: "box",
    children: [
      { label: "Nguyên liệu", href: "/quan-ly/nguyen-lieu", permission: P.INVENTORY, ready: true },
      {
        label: "Định lượng, giá vốn",
        href: "/quan-ly/dinh-luong",
        permission: P.INVENTORY,
        ready: true,
      },
      { label: "Nhập hàng", href: "/quan-ly/nhap-hang", permission: P.INVENTORY, ready: true },
      {
        label: "Nhà cung cấp",
        href: "/quan-ly/nha-cung-cap",
        permission: P.INVENTORY,
        ready: true,
      },
      { label: "Kiểm kho", href: "/quan-ly/kiem-kho", permission: P.INVENTORY, ready: true },
      {
        label: "Thẻ kho, chứng từ",
        href: "/quan-ly/the-kho",
        permission: P.INVENTORY,
        ready: true,
      },
    ],
  },
  {
    key: "finance",
    label: "Tài chính",
    icon: "wallet",
    children: [
      {
        label: "Sổ quỹ",
        href: "/quan-ly/so-quy",
        permission: P.INVENTORY,
        ready: true,
        finance: true,
      },
      {
        label: "Lãi lỗ",
        href: "/quan-ly/lai-lo",
        permission: P.INVENTORY,
        ready: true,
        finance: true,
      },
    ],
  },
  {
    key: "staff",
    label: "Nhân viên",
    icon: "staff",
    children: [
      { label: "Người dùng", href: "/quan-ly/nguoi-dung", permission: P.SYSTEM, ready: true },
      { label: "Vai trò, quyền", href: "/quan-ly/vai-tro", permission: P.SYSTEM, ready: true },
      {
        label: "Lịch làm việc",
        href: "/quan-ly/lich-lam-viec",
        permission: P.SYSTEM,
        ready: true,
      },
      {
        label: "Chấm công",
        href: "/quan-ly/cham-cong",
        permission: P.SYSTEM,
        ready: true,
      },
      {
        label: "Bảng lương",
        href: "/quan-ly/bang-luong",
        permission: P.PAYROLL,
        ready: true,
      },
    ],
  },
  {
    key: "reports",
    label: "Báo cáo",
    icon: "chart",
    children: [
      {
        label: "Trợ lý số liệu",
        href: "/quan-ly/tro-ly",
        permission: P.REPORT,
        owner: true,
        ready: true,
      },
      {
        label: "Cuối ngày, theo ca",
        href: "/quan-ly/bao-cao",
        permission: P.REPORT,
        ready: true,
      },
      {
        label: "Bán hàng theo kỳ",
        href: "/quan-ly/bao-cao/ban-hang",
        permission: P.REPORT,
        full: true,
        ready: true,
      },
      {
        label: "Hủy, giảm giá, hoàn tiền",
        href: "/quan-ly/bao-cao/huy-giam-hoan",
        permission: P.REPORT,
        full: true,
        ready: true,
      },
      {
        label: "Dấu hiệu bất thường",
        href: "/quan-ly/bao-cao/bat-thuong",
        permission: P.REPORT,
        full: true,
        ready: true,
        badge: "/api/reports/anomalies/today",
      },
    ],
  },
  {
    key: "system",
    label: "Hệ thống",
    icon: "gear",
    children: [
      {
        label: "Chi nhánh",
        href: "/quan-ly/chi-nhanh",
        permission: P.SYSTEM,
        owner: true,
        ready: true,
      },
      { label: "Cài đặt chung", href: "/quan-ly/cai-dat", permission: P.SYSTEM, ready: true },
      { label: "Nhật ký thao tác", href: "/quan-ly/nhat-ky", permission: P.SYSTEM, ready: true },
      {
        label: "Hàng đợi, sao lưu",
        href: "/quan-ly/he-thong",
        permission: P.SYSTEM,
        alsoFor: [P.EXPORT],
        ready: true,
      },
    ],
  },
];

/** Trang Quản lý được vào nếu có ít nhất một quyền quản lý. */
export const ADMIN_PERMISSIONS = [
  P.REPORT,
  P.MENU,
  P.SYSTEM,
  P.INVENTORY,
  P.CUSTOMER,
  P.PAYROLL,
  P.EXPORT,
];
