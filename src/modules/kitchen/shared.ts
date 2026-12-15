// Phần dùng chung máy chủ và màn hình bếp (2.3, KE-HOACH 5.2 "Quy tắc màn hình bếp").
import { z } from "zod";

export type KitchenStatus = "SENT" | "PREPARING" | "READY";

/** Một dòng món trên màn bếp. Số lượng là số thường (1, 2, 1.35 kg). */
export interface KitchenItem {
  id: string;
  orderId: string;
  orderCode: string;
  orderType: "DINE_IN" | "TAKEAWAY" | "DELIVERY";
  /** Đơn đã thanh toán xong (mang về trả trước): vẫn làm tiếp */
  orderClosed: boolean;
  where: string; // "Bàn 3", "Bàn 9 + 10", "Mang về #12"
  guests: number | null;
  staff: string | null;
  stationId: string;
  categoryId: string | null; // nhóm món gốc, để lọc
  productId: string | null;
  name: string;
  unit: string;
  quantity: number;
  readyQty: number;
  servedQty: number;
  byWeight: boolean;
  pendingWeight: boolean;
  status: KitchenStatus;
  note: string | null;
  modifiers: string[];
  priority: boolean;
  takeaway: boolean;
  parent: string | null; // thuộc combo nào
  ticketId: string | null;
  batch: number; // lần gửi thứ mấy của đơn
  sentAt: string;
  startedAt: string | null;
  readyAt: string | null;
  remindedAt: string | null;
  /** Còn phải làm (số phần chưa xong) */
  pending: number;
  /** Đã xong, chờ mang ra (0 nếu đơn tại bàn đã trả: khách dùng xong rồi) */
  toServe: number;
}

/** Một lần hủy (một món, cả combo hoặc cả đơn) gộp thành một báo hủy */
export interface KitchenCancel {
  id: string; // đơn:giờ hủy
  where: string;
  wholeOrder: boolean;
  items: {
    id: string;
    stationId: string;
    name: string;
    quantity: number;
    unit: string;
    byWeight: boolean;
    parent: string | null;
  }[];
  reason: string | null;
  by: string | null;
  approvedBy: string | null;
  at: string;
}

export interface KitchenNotice {
  id: string; // đơn:lần
  stationIds: string[];
  message: string;
  by: string | null;
  at: string;
}

export interface KitchenBoard {
  now: string;
  dayStart: string;
  items: KitchenItem[];
  cancels: KitchenCancel[];
  notices: KitchenNotice[];
  stations: { id: string; name: string }[];
  categories: { id: string; name: string }[];
  /** Thời gian ra món trong ngày theo khu: tổng giây và số món */
  speed: { stationId: string; seconds: number; count: number }[];
  soldOutCount: number;
}

/** Món trong bảng "Báo hết món" (2.3.6) */
export interface KitchenProduct {
  id: string;
  name: string;
  price: number;
  byWeight: boolean;
  unit: string;
  stationId: string | null;
  categoryName: string;
  hidden: boolean;
  soldOut: boolean;
  soldOutUntil: string | null;
  manual: boolean; // giữ tới khi mở lại
  soldOutAt: string | null;
  soldOutBy: string | null;
  /** Phần còn chờ trong phiếu đang làm: "Bàn 3 ×2, Mang về #12 ×1" */
  pendingQty: number;
  pendingWhere: string;
}

export const KITCHEN_ACTIONS = ["start", "wait", "ready", "undo", "serve"] as const;
export type KitchenAction = (typeof KITCHEN_ACTIONS)[number];

export const kitchenActionSchema = z
  .object({
    action: z.enum(KITCHEN_ACTIONS),
    itemIds: z.array(z.string().length(26)).min(1).max(200),
    /** Chỉ với "ready" một dòng: số phần xong thêm (Xong 1 suất). Để trống là xong hết. */
    quantity: z.number().int().positive().max(1000).optional(),
  })
  .refine((v) => v.quantity === undefined || (v.action === "ready" && v.itemIds.length === 1), {
    message: "Chỉ báo xong từng suất cho một món",
  });
export type KitchenActionInput = z.input<typeof kitchenActionSchema>;

export const soldOutSchema = z.object({
  soldOut: z.boolean(),
  /** "day": tự mở lại đầu ngày bán hàng mới (mặc định); "manual": giữ tới khi mở lại */
  until: z.enum(["day", "manual"]).optional(),
});

export const kitchenHiddenSchema = z.object({
  productId: z.string().length(26),
  hidden: z.boolean(),
});

/** Mức của đồng hồ chờ theo hai ngưỡng (phút) */
export type WaitLevel = "ok" | "slow" | "late";
export function waitLevel(seconds: number, yellow: number, red: number): WaitLevel {
  const m = Math.floor(seconds / 60);
  if (m >= red) return "late";
  if (m >= yellow) return "slow";
  return "ok";
}

/** 00:00 đồng hồ chờ; quá một giờ thì 1:05:00 */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** "2 ×" hoặc "1,35 kg" */
export function qtyText(i: { quantity: number; byWeight: boolean; unit: string }): string {
  if (i.byWeight) return `${String(i.quantity).replace(".", ",")} ${i.unit}`;
  return `${String(i.quantity).replace(".", ",")}`;
}
