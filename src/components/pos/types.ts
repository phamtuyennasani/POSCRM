import type { Catalog, CatalogProduct } from "@/modules/menu/catalog";
import type { OrderView } from "@/modules/orders/queries";
import type { PosSetup } from "@/modules/orders/pos-setup";

// Kiểu dữ liệu màn thu ngân, lấy đúng từ API (chỉ dùng kiểu, không kéo mã máy chủ xuống trình duyệt).
export type { Catalog, CatalogProduct, OrderView, PosSetup };
export type OrderLine = OrderView["items"][number];

export interface FloorOrder {
  id: string;
  code: string;
  type: "DINE_IN" | "TAKEAWAY" | "DELIVERY";
  guestCount: number;
  openedAt: string;
  total: number;
  paidTotal: number;
  provisional: boolean;
  queueNumber: number | null;
  tableIds: string[];
  drafts: number;
  pendingWeight: boolean;
  version: number;
}

export interface Floor {
  areas: { id: string; name: string }[];
  tables: { id: string; name: string; areaId: string; seats: number; orderIds: string[] }[];
  orders: FloorOrder[];
}

export interface Me {
  id: string;
  name: string;
  roleName: string;
  grants: Record<string, string>;
}

/** Tên hiển thị của đơn: "Bàn 3", "Bàn 9 + 10", "Mang về #12". */
export function orderLabel(
  o: { type: string; tableIds: string[]; queueNumber: number | null; code: string },
  floor: Floor,
): string {
  if (o.tableIds.length) {
    return o.tableIds.map((id) => floor.tables.find((t) => t.id === id)?.name ?? "?").join(" + ");
  }
  return o.queueNumber ? `Mang về #${o.queueNumber}` : `Mang về ${o.code}`;
}
