// Trang Quản lý xem gộp mọi chi nhánh, lọc được từng nơi (KE-HOACH quyết định 146, 151). Dùng chung máy chủ và trình duyệt.

/** Tiêu đề mang mã chi nhánh của một lệnh gọi API; liên kết tải tệp và ảnh dùng tham số `cn` thay tiêu đề. */
export const BRANCH_HEADER = "x-chi-nhanh";
/** Giá trị của tiêu đề và của `?cn=` khi trang đang xem mọi chi nhánh. */
export const ALL_BRANCHES = "all";

export interface BranchOption {
  id: string;
  name: string;
  code: string;
}

/** Phạm vi chi nhánh một trang đang xem. */
export interface BranchView {
  options: BranchOption[];
  /** Chi nhánh đang lọc; null là đang xem mọi chi nhánh. */
  selected: string | null;
  /** Hàng lọc có mục "Tất cả chi nhánh". Trang khai báo riêng từng nơi (bàn, cài đặt, mẫu in) thì không có. */
  total: boolean;
}

/**
 * Trang Quản lý mở ra thì thấy gì (KE-HOACH quyết định 151):
 * - `report`: báo cáo, thống kê. Mở ra là số của tất cả chi nhánh cộng lại, lọc được từng nơi.
 * - `list`: danh sách ghép được nhiều nơi (món, khách, kho). Mở ra là chi nhánh chính, chọn được "Tất cả chi nhánh".
 * - `single`: khai báo riêng từng nơi (bàn, máy in, cài đặt). Mở ra là chi nhánh chính, mỗi lần làm với một nơi.
 */
export type PageKind = "report" | "list" | "single";

/** Trang mở ra xem nơi nào; `options` xếp chi nhánh chính lên đầu, `selected` trống là tất cả chi nhánh. */
export function openingView(
  options: { id: string; code: string }[],
  kind: PageKind,
  cn: string | string[] | undefined,
): { selected: string | null; total: boolean } {
  const total = kind !== "single";
  const picked = options.find((b) => b.code === cn);
  if (picked) return { selected: picked.id, total };
  const all = options.length > 1 && (kind === "report" || (kind === "list" && cn === ALL_BRANCHES));
  return { selected: all ? null : (options[0]?.id ?? null), total };
}
