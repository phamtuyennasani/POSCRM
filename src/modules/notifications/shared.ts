// Thông báo trên thu ngân (2.5.2; KE-HOACH 5.2 "Quy tắc thông báo từ bếp trên thu ngân", quyết định
// 65–69). Dùng chung giữa máy chủ và trình duyệt; ứng dụng phục vụ ở GĐ7 đọc cùng dạng dữ liệu.

export type NoticeKind = "KITCHEN_READY" | "SOLD_OUT" | "BACK_ON_SALE";

/** Trạng thái tính lúc đọc (quyết định 67): món xong theo món trên đơn, hết món theo món còn hết không. */
export type NoticeStatus =
  | "waiting" // chờ mang ra
  | "served" // đã mang ra
  | "returned" // khách đã trả hết
  | "undone" // bếp sửa bấm nhầm, trả về đang làm
  | "cancelled" // món đã hủy
  | "closed" // đơn tại bàn đã thanh toán
  | "soldout" // đang hết
  | "reopened" // đã mở bán lại
  | "info";

export interface NoticeView {
  id: string;
  kind: NoticeKind;
  title: string;
  body: string | null;
  at: string;
  /** Đơn đang giữ món (đơn có thể đã ghép, tách sau khi bếp báo) */
  orderId: string | null;
  /** Đơn còn mở thì có nút "Mở đơn" */
  orderOpen: boolean;
  /** Món đã sang bàn khác sau khi bếp báo: chỗ hiện tại, để mang ra đúng bàn */
  movedTo: string | null;
  status: NoticeStatus;
}

/** Nội dung chụp lại lúc bếp báo xong: món nào, xong tới đâu (số nghìn, như cột số lượng). */
export interface ReadyNoticeData {
  where: string;
  stations: string[];
  items: {
    id: string;
    name: string;
    unit: string;
    byWeight: boolean;
    quantity: number;
    readyTo: number;
    /** Bếp đã sửa bấm nhầm phần này */
    undone?: boolean;
  }[];
}

export const NOTICE_STATUS_LABEL: Record<NoticeStatus, string> = {
  waiting: "Chờ mang ra",
  served: "Đã mang ra",
  returned: "Khách đã trả hết",
  undone: "Bếp trả về đang làm",
  cancelled: "Món đã hủy",
  closed: "Đơn đã thanh toán",
  soldout: "Đang hết",
  reopened: "Đã mở bán lại",
  info: "",
};

/** Còn việc phải để ý thì mới tính vào số "mới"; món đã mang ra, đã hủy thì thôi (quyết định 65). */
export function needsAttention(n: Pick<NoticeView, "status">): boolean {
  return n.status === "waiting" || n.status === "soldout" || n.status === "info";
}

/** Số thông báo giữ trong danh sách (quyết định 65). */
export const NOTICE_LIMIT = 50;
