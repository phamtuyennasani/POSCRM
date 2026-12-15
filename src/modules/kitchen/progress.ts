// Tiến độ chế biến của một dòng món (2.3.3), tính bằng phần nghìn (milli) để không sai số.
// Dùng chung cho màn bếp, ra món ở thu ngân, tách bàn và hủy một phần.
import type { Milli } from "@/lib/quantity";

export type ItemFlowStatus = "SENT" | "PREPARING" | "READY" | "SERVED";

export interface ItemProgress {
  status: string;
  quantity: Milli;
  readyQty: Milli;
  servedQty: Milli;
}

/** Số phần đã xong: đã mang ra coi như đã xong; dòng "xong", "đã ra" trước khi có cột này là xong hết. */
export function readyOf(i: ItemProgress): Milli {
  if (i.status === "READY" || i.status === "SERVED") return i.quantity;
  return Math.min(i.quantity, Math.max(i.readyQty, i.servedQty));
}

/** Trạng thái theo số phần đã xong và đã mang ra. Chỉ dùng cho dòng đã gửi bếp. */
export function flowStatus(
  prev: string,
  quantity: Milli,
  ready: Milli,
  served: Milli,
): ItemFlowStatus {
  if (served >= quantity) return "SERVED";
  if (ready >= quantity) return "READY";
  if (ready > 0 || prev === "PREPARING" || prev === "READY") return "PREPARING";
  return "SENT";
}
