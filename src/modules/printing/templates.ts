import { z } from "zod";

// Mẫu in (1A.3.4, 1A.3.5): mỗi loại phiếu một bộ tùy chọn bật tắt từng dòng, lời chào, cỡ chữ.
// Tùy chọn lưu trong bảng print_templates theo chi nhánh; khóa nào chưa lưu thì lấy mặc định.
// File này dùng chung cho máy chủ (dựng phiếu) và giao diện (trang chỉnh mẫu in).

export const TEMPLATE_KINDS = ["RECEIPT", "PROVISIONAL", "KITCHEN", "CANCEL", "SHIFT"] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number];

export const TEMPLATE_INFO: Record<TemplateKind, { name: string; description: string }> = {
  RECEIPT: { name: "Hóa đơn", description: "In khi thanh toán xong, đưa cho khách" },
  PROVISIONAL: { name: "Tạm tính", description: "In cho khách xem trước khi thanh toán" },
  KITCHEN: { name: "Phiếu bếp", description: "Phiếu chế biến, nhắc món in ra khu chế biến" },
  CANCEL: { name: "Phiếu hủy món", description: "Báo bếp ngừng làm món đã gửi" },
  SHIFT: { name: "Phiếu bàn giao ca", description: "In khi kết ca, kèm chữ ký bàn giao" },
};

export const FONT_SCALES = { small: 0.9, normal: 1, large: 1.15 } as const;
export type FontScale = keyof typeof FONT_SCALES;
const fontScale = z.enum(["small", "normal", "large"]);
const text = (max: number) => z.string().max(max);

const billSchema = z.object({
  showLogo: z.boolean(),
  showStoreName: z.boolean(),
  showAddress: z.boolean(),
  showPhone: z.boolean(),
  showTaxCode: z.boolean(),
  title: text(60),
  showOrderCode: z.boolean(),
  showTable: z.boolean(),
  showGuestCount: z.boolean(),
  showCashier: z.boolean(),
  showTime: z.boolean(),
  showUnitPrice: z.boolean(),
  showModifiers: z.boolean(),
  showComboItems: z.boolean(),
  showNotes: z.boolean(),
  showTaxSymbol: z.boolean(),
  showTaxTable: z.boolean(),
  showPayments: z.boolean(),
  showPaymentQr: z.boolean(),
  showLookupQr: z.boolean(),
  showCustomer: z.boolean(),
  greeting: text(200),
  footer: text(300),
  fontScale,
});
export type BillOptions = z.infer<typeof billSchema>;

const kitchenSchema = z.object({
  title: text(40),
  showStation: z.boolean(),
  showOrderCode: z.boolean(),
  showGuestCount: z.boolean(),
  showStaff: z.boolean(),
  showTime: z.boolean(),
  showModifiers: z.boolean(),
  showNotes: z.boolean(),
  showComboName: z.boolean(),
  fontScale,
});
export type KitchenOptions = z.infer<typeof kitchenSchema>;

const shiftSchema = z.object({
  title: text(60),
  showStoreName: z.boolean(),
  showCashier: z.boolean(),
  showTime: z.boolean(),
  showSales: z.boolean(),
  showPaymentMethods: z.boolean(),
  showCashTransactions: z.boolean(),
  showCashCount: z.boolean(),
  showCancellations: z.boolean(),
  showSignatures: z.boolean(),
  fontScale,
});
export type ShiftOptions = z.infer<typeof shiftSchema>;

export interface TemplateOptionsMap {
  RECEIPT: BillOptions;
  PROVISIONAL: BillOptions;
  KITCHEN: KitchenOptions;
  CANCEL: KitchenOptions;
  SHIFT: ShiftOptions;
}
export type AnyTemplateOptions = TemplateOptionsMap[TemplateKind];

export const TEMPLATE_SCHEMAS = {
  RECEIPT: billSchema,
  PROVISIONAL: billSchema,
  KITCHEN: kitchenSchema,
  CANCEL: kitchenSchema,
  SHIFT: shiftSchema,
} as const;

const billDefaults: Omit<BillOptions, "title" | "showPayments" | "showPaymentQr" | "showLookupQr"> =
  {
    showLogo: true,
    showStoreName: true,
    showAddress: true,
    showPhone: true,
    showTaxCode: true,
    showOrderCode: true,
    showTable: true,
    showGuestCount: true,
    showCashier: true,
    showTime: true,
    showUnitPrice: true,
    showModifiers: true,
    showComboItems: true,
    showNotes: false,
    showTaxSymbol: true,
    showTaxTable: true,
    showCustomer: true,
    greeting: "Cảm ơn quý khách, hẹn gặp lại!",
    footer: "",
    fontScale: "normal",
  };

const kitchenDefaults: Omit<KitchenOptions, "title"> = {
  showStation: true,
  showOrderCode: true,
  showGuestCount: true,
  showStaff: true,
  showTime: true,
  showModifiers: true,
  showNotes: true,
  showComboName: true,
  fontScale: "normal",
};

export const TEMPLATE_DEFAULTS: TemplateOptionsMap = {
  RECEIPT: {
    ...billDefaults,
    title: "HÓA ĐƠN BÁN HÀNG",
    showPayments: true,
    showPaymentQr: false,
    showLookupQr: true,
  },
  PROVISIONAL: {
    ...billDefaults,
    title: "PHIẾU TẠM TÍNH",
    showPayments: false,
    showPaymentQr: true,
    showLookupQr: false,
    greeting: "Quý khách vui lòng kiểm tra lại món trước khi thanh toán",
  },
  KITCHEN: { ...kitchenDefaults, title: "PHIẾU CHẾ BIẾN" },
  CANCEL: { ...kitchenDefaults, title: "HỦY MÓN" },
  SHIFT: {
    title: "PHIẾU BÀN GIAO CA",
    showStoreName: true,
    showCashier: true,
    showTime: true,
    showSales: true,
    showPaymentMethods: true,
    showCashTransactions: true,
    showCashCount: true,
    showCancellations: true,
    showSignatures: true,
    fontScale: "normal",
  },
};

/**
 * Đọc tùy chọn đã lưu: khóa nào hợp lệ thì dùng, khóa thiếu hoặc sai kiểu thì lấy mặc định.
 * Nhờ vậy thêm dòng mới vào mẫu ở bản sau không làm hỏng mẫu cũ.
 */
export function resolveTemplateOptions<K extends TemplateKind>(
  kind: K,
  raw: unknown,
): TemplateOptionsMap[K] {
  const out: Record<string, unknown> = { ...TEMPLATE_DEFAULTS[kind] };
  if (raw && typeof raw === "object") {
    const shape = TEMPLATE_SCHEMAS[kind].shape as Record<string, z.ZodType>;
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      const s = shape[k];
      if (!s) continue;
      const r = s.safeParse(v);
      if (r.success) out[k] = r.data;
    }
  }
  return out as TemplateOptionsMap[K];
}

// Danh sách dòng cho trang chỉnh mẫu in, chia theo phần của phiếu.
export type TemplateField =
  | { key: string; label: string; type: "switch"; hint?: string }
  | { key: string; label: string; type: "text" | "textarea"; placeholder?: string; max: number }
  | { key: string; label: string; type: "font" };

export interface TemplateSection {
  title: string;
  fields: TemplateField[];
}

const billSections = (kind: "RECEIPT" | "PROVISIONAL"): TemplateSection[] => [
  {
    title: "Đầu phiếu",
    fields: [
      { key: "showLogo", label: "Logo quán", type: "switch", hint: "Ảnh logo ở Cài đặt chung" },
      { key: "showStoreName", label: "Tên quán", type: "switch" },
      { key: "showAddress", label: "Địa chỉ", type: "switch" },
      { key: "showPhone", label: "Số điện thoại", type: "switch" },
      { key: "showTaxCode", label: "Mã số thuế", type: "switch" },
      { key: "title", label: "Tiêu đề phiếu", type: "text", max: 60 },
    ],
  },
  {
    title: "Thông tin đơn",
    fields: [
      { key: "showOrderCode", label: "Mã đơn", type: "switch" },
      { key: "showTable", label: "Bàn, số thứ tự mang về", type: "switch" },
      { key: "showGuestCount", label: "Số khách", type: "switch" },
      { key: "showCashier", label: "Thu ngân", type: "switch" },
      { key: "showTime", label: "Giờ in", type: "switch" },
      { key: "showCustomer", label: "Khách hàng, thông tin xuất hóa đơn", type: "switch" },
    ],
  },
  {
    title: "Danh sách món",
    fields: [
      {
        key: "showUnitPrice",
        label: "Đơn giá",
        type: "switch",
        hint: "Khổ 80 mm có cột riêng. Khổ 58 mm in số lượng × đơn giá dưới tên món.",
      },
      { key: "showModifiers", label: "Topping, cỡ món", type: "switch" },
      { key: "showComboItems", label: "Món trong combo", type: "switch" },
      { key: "showNotes", label: "Ghi chú món", type: "switch" },
      {
        key: "showTaxSymbol",
        label: "Ký hiệu mức thuế cạnh từng món",
        type: "switch",
        hint: "Chỉ in khi tính thuế theo phương pháp khấu trừ",
      },
    ],
  },
  {
    title: "Cuối phiếu",
    fields: [
      {
        key: "showTaxTable",
        label: "Bảng thuế GTGT theo từng thuế suất",
        type: "switch",
        hint: "Giá chưa thuế, tiền thuế từng mức; chỉ in khi tính thuế theo phương pháp khấu trừ",
      },
      ...(kind === "RECEIPT"
        ? [
            {
              key: "showPayments",
              label: "Hình thức thanh toán, tiền khách đưa, tiền thừa",
              type: "switch" as const,
            },
            {
              key: "showLookupQr",
              label: "Mã QR tra cứu hóa đơn điện tử",
              type: "switch" as const,
            },
          ]
        : [
            {
              key: "showPaymentQr",
              label: "Mã QR chuyển khoản đúng số tiền",
              type: "switch" as const,
              hint: "Cần số tài khoản ngân hàng của quán",
            },
          ]),
      {
        key: "greeting",
        label: "Lời chào",
        type: "text",
        max: 200,
        placeholder: "Cảm ơn quý khách",
      },
      {
        key: "footer",
        label: "Dòng cuối phiếu",
        type: "textarea",
        max: 300,
        placeholder: "Ví dụ: Wifi: TenQuan · Mật khẩu: 12345678",
      },
      { key: "fontScale", label: "Cỡ chữ", type: "font" },
    ],
  },
];

const kitchenSections: TemplateSection[] = [
  {
    title: "Đầu phiếu",
    fields: [
      { key: "title", label: "Tiêu đề phiếu", type: "text", max: 40 },
      { key: "showStation", label: "Tên khu chế biến", type: "switch" },
      { key: "showOrderCode", label: "Mã đơn", type: "switch" },
      { key: "showGuestCount", label: "Số khách", type: "switch" },
      { key: "showStaff", label: "Người gọi, người hủy", type: "switch" },
      { key: "showTime", label: "Giờ gửi", type: "switch" },
    ],
  },
  {
    title: "Món",
    fields: [
      { key: "showModifiers", label: "Topping, cỡ món", type: "switch" },
      { key: "showNotes", label: "Ghi chú món", type: "switch" },
      { key: "showComboName", label: "Thuộc combo nào", type: "switch" },
      { key: "fontScale", label: "Cỡ chữ", type: "font" },
    ],
  },
];

export const TEMPLATE_SECTIONS: Record<TemplateKind, TemplateSection[]> = {
  RECEIPT: billSections("RECEIPT"),
  PROVISIONAL: billSections("PROVISIONAL"),
  KITCHEN: kitchenSections,
  CANCEL: kitchenSections,
  SHIFT: [
    {
      title: "Đầu phiếu",
      fields: [
        { key: "title", label: "Tiêu đề phiếu", type: "text", max: 60 },
        { key: "showStoreName", label: "Tên quán", type: "switch" },
        { key: "showCashier", label: "Thu ngân", type: "switch" },
        { key: "showTime", label: "Giờ mở ca, kết ca", type: "switch" },
      ],
    },
    {
      title: "Nội dung",
      fields: [
        { key: "showSales", label: "Doanh thu, số hóa đơn", type: "switch" },
        { key: "showPaymentMethods", label: "Tiền theo từng hình thức", type: "switch" },
        { key: "showCashTransactions", label: "Phiếu thu, phiếu chi trong ca", type: "switch" },
        {
          key: "showCashCount",
          label: "Tiền mặt lý thuyết, đếm được, chênh lệch",
          type: "switch",
        },
        { key: "showCancellations", label: "Món hủy, đơn hủy", type: "switch" },
        { key: "showSignatures", label: "Chỗ ký bàn giao", type: "switch" },
        { key: "fontScale", label: "Cỡ chữ", type: "font" },
      ],
    },
  ],
};

export const FONT_SCALE_LABELS: Record<FontScale, string> = {
  small: "Nhỏ",
  normal: "Vừa",
  large: "Lớn",
};
