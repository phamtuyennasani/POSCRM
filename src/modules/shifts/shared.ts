import type { ShiftDeposits } from "./deposits";
import { z } from "zod";

// Ca và thu chi (1B.4, KE-HOACH 5.4): phần dùng chung máy chủ và giao diện, không đọc cơ sở dữ liệu.

/** Mệnh giá tiền Việt dùng khi đếm két (tiền polymer và tiền giấy nhỏ). */
export const DENOMINATIONS = [
  500_000, 200_000, 100_000, 50_000, 20_000, 10_000, 5_000, 2_000, 1_000,
];

/** Loại phiếu chi, phiếu thu hay gặp ở quán. "Khác" thì bắt buộc ghi chú. */
export const CASH_CATEGORIES = {
  OUT: [
    "Mua đá",
    "Mua rau củ, đồ tươi",
    "Trả tiền hàng nhà cung cấp",
    "Tạm ứng nhân viên",
    "Nộp tiền cho chủ quán",
    "Khác",
  ],
  IN: ["Nộp thêm tiền lẻ vào két", "Thu tiền khách nợ", "Bán vỏ chai, phế liệu", "Khác"],
} as const;

export const OTHER_CATEGORY = "Khác";

export type CashKind = "IN" | "OUT";

export const CASH_KIND_LABEL: Record<CashKind, string> = { IN: "Phiếu thu", OUT: "Phiếu chi" };

/** Tên ca: "Ca 2 · 15/12" theo thứ tự trong ngày bán hàng. */
export function shiftName(dayIndex: number, businessDay: string): string {
  const [, m, d] = businessDay.split("-");
  return `Ca ${dayIndex} · ${d}/${m}`;
}

const money = z.number().int().min(0).max(10_000_000_000);

export const openShiftSchema = z.object({
  openingCash: money,
  note: z.string().trim().max(255).nullish(),
});

export const cashCountSchema = z
  .array(
    z.object({
      value: z
        .number()
        .int()
        .refine((v) => DENOMINATIONS.includes(v), "Mệnh giá không hợp lệ"),
      qty: z.number().int().min(0).max(100_000),
    }),
  )
  .max(DENOMINATIONS.length);

export const closeShiftSchema = z.object({
  /** Tiền mặt lý thuyết máy đang thấy; máy chủ tính lại khác thì báo để thu ngân xem lại. */
  expectedCash: z.number().int(),
  countedCash: money,
  foreignCount: z
    .array(
      z.object({ code: z.string().length(3), expected: z.int(), counted: z.int().nonnegative() }),
    )
    .max(180)
    .optional(),
  cashCount: cashCountSchema.nullish(),
  reason: z.string().trim().max(255).nullish(),
  /** Số trên phiếu tổng kết của từng máy POS (1B.3.15); bỏ trống là chưa đối chiếu. */
  cardSlips: z
    .array(z.object({ terminal: z.string().trim().max(100), amount: money.nullable() }))
    .max(20)
    .nullish(),
  print: z.boolean().optional(),
});

export const cashTransactionSchema = z
  .object({
    kind: z.enum(["IN", "OUT"]),
    category: z.string().trim().min(1, "Chọn loại phiếu").max(80),
    amount: z.number().int().min(1000, "Số tiền tối thiểu 1.000đ").max(1_000_000_000),
    includeInProfit: z.boolean().optional(),
    person: z.string().trim().max(100).nullish(),
    note: z.string().trim().max(255).nullish(),
    print: z.boolean().optional(),
  })
  .refine((v) => v.category !== OTHER_CATEGORY || !!v.note, {
    message: 'Loại "Khác" cần ghi chú chi vào việc gì',
    path: ["note"],
  });

export const voidCashSchema = z.object({ reason: z.string().trim().min(2).max(255) });

/** Số liệu của một ca: tính trực tiếp khi ca đang mở, chụp lại khi kết ca. */
export interface ShiftSummary {
  collectors?: string[]; // Chụp tên người thực thu, độc lập người mở và kết ca.
  deposits?: ShiftDeposits; // Ca đã đóng trước khi tách tiền cọc chưa có trường này.
  foreign?: {
    code: string;
    expected: number;
    counted?: number;
    converted: number;
    change: number;
  }[];
  openingCash: number;
  cashSales: number; // tiền mặt thu trong ca (đã trừ tiền thừa trả khách)
  cashVoids: number; // tiền mặt của ca trước bị hủy trong ca này (trả lại khách từ két)
  /** Tiền mặt hoàn cho khách trong ca (2.2); ca kết trước khi có hoàn tiền không có trường này */
  cashRefunds?: number;
  refunds?: {
    count: number;
    amount: number;
    byMethod: { kind: string; name: string; amount: number; count: number }[];
  };
  cashIn: number; // tổng phiếu thu
  cashOut: number; // tổng phiếu chi
  expectedCash: number; // tiền mặt lý thuyết
  byMethod: { kind: string; name: string; amount: number; count: number }[];
  cards: { terminal: string; amount: number; count: number }[];
  receipts: number; // số hóa đơn đã đóng trong ca
  revenue: number;
  discount: number;
  vouchers: {
    id: string;
    code: string;
    kind: CashKind;
    category: string;
    amount: number;
    person: string | null;
    note: string | null;
    at: string;
    by: string;
  }[];
  cancelledItems: number;
  cancelledOrders: number;
  openOrders: { count: number; labels: string[] };
}

export interface ShiftView {
  id: string;
  code: string;
  name: string; // Ca 2 · 15/12
  businessDay: string;
  status: "OPEN" | "CLOSED";
  openedAt: string;
  openedBy: string;
  openedById: string;
  closedAt: string | null;
  closedBy: string | null;
  countedCash: number | null;
  difference: number | null;
  diffReason: string | null;
  cashCount: { value: number; qty: number }[] | null;
  cardCheck: { terminal: string; expected: number; slip: number | null }[] | null;
  printCount: number;
  summary: ShiftSummary;
}

/** Tóm tắt ca trước, gợi ý khi mở ca mới. */
export interface LastShiftInfo {
  name: string;
  closedAt: string;
  closedBy: string;
  openingCash: number;
  countedCash: number | null;
  difference: number | null;
}

export const countTotal = (rows: { value: number; qty: number }[]) =>
  rows.reduce((s, r) => s + r.value * r.qty, 0);

/** Lý do mở két ngoài giao dịch (quyết định 91). */
export const DRAWER_REASONS = ["Đổi tiền lẻ", "Kiểm tra tiền trong két"] as const;
export const drawerSchema = z.object({
  reason: z.string().trim().min(1, "Phải chọn hoặc nhập lý do mở két").max(200),
});
