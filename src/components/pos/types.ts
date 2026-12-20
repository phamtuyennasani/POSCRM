import type { Catalog, CatalogProduct } from "@/modules/menu/catalog";
import type { OrderView } from "@/modules/orders/queries";
import type { PosSetup } from "@/modules/orders/pos-setup";
import type { OrderPriceInfo } from "@/modules/price-lists/order-pricing";
import { awayOrderName, type OrderNameParts } from "@/modules/orders/label";

// Kiểu dữ liệu màn thu ngân, lấy đúng từ API (chỉ dùng kiểu, không kéo mã máy chủ xuống trình duyệt).
export type { Catalog, CatalogProduct, OrderPriceInfo, OrderView, PosSetup };
export type OrderLine = OrderView["items"][number];

export interface FloorOrder {
  paymentRequest?: OrderView["paymentRequest"];
  id: string;
  code: string;
  type: "DINE_IN" | "TAKEAWAY" | "DELIVERY";
  guestCount: number;
  openedAt: string;
  total: number;
  paidTotal: number;
  amountDue: number;
  provisional: boolean;
  queueNumber: number | null;
  channelName: string | null; // đơn từ app giao đồ ăn (2.7.1)
  appOrderCode: string | null;
  tableIds: string[];
  drafts: number;
  qrPending?: number;
  pendingWeight: boolean;
  version: number;
}

export interface Floor {
  bookings: { tableId: string | null; startAt: string; guests: number }[];
  areas: { id: string; name: string }[];
  tables: {
    id: string;
    name: string;
    areaId: string;
    seats: number;
    qrPending?: number;
    orderIds: string[];
  }[];
  orders: FloorOrder[];
}

/** Ca thu ngân trên màn thu ngân (1B.4): ca đang mở, số liệu (người thu tiền mới thấy), ca trước. */
export interface ShiftState {
  open: { id: string; name: string; openedBy: string; openedAt: string } | null;
  detail: import("@/modules/shifts/shared").ShiftView | null;
  last: import("@/modules/shifts/shared").LastShiftInfo | null;
}

export interface Me {
  branchName: string;
  id: string;
  name: string;
  roleName: string;
  dutyManager?: { id: string; name: string };
  roleCode: string | null;
  grants: Record<string, string>;
}

/** Tên hiển thị của đơn: "Bàn 3", "Bàn 9 + 10", "Mang về #12", "GrabFood · GF-123". */
export function orderLabel(o: OrderNameParts & { tableIds: string[] }, floor: Floor): string {
  if (o.tableIds.length) {
    return o.tableIds.map((id) => floor.tables.find((t) => t.id === id)?.name ?? "?").join(" + ");
  }
  return awayOrderName(o);
}
