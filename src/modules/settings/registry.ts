import { z } from "zod";

// Danh mục cài đặt (0.5.1, KE-HOACH nguyên tắc 10: cấu hình thay vì viết cứng).
// Mỗi khóa có kiểu dữ liệu và giá trị mặc định; giá trị lưu theo chi nhánh trong bảng settings.
// File này dùng chung cho máy chủ và giao diện.

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Giờ dạng HH:mm");

export const SETTINGS = {
  // Cửa hàng (0.5.2)
  "store.name": { schema: z.string().max(191), default: "Nhà hàng của tôi", label: "Tên quán" },
  "store.address": { schema: z.string().max(255), default: "", label: "Địa chỉ" },
  "store.phone": { schema: z.string().max(30), default: "", label: "Số điện thoại" },
  "store.taxCode": { schema: z.string().max(20), default: "", label: "Mã số thuế" },
  "store.logo": { schema: z.string().max(200_000), default: "", label: "Logo (ảnh dạng data URL)" },
  // Ngày bán hàng (0.5.3)
  "day.cutoff": { schema: hhmm, default: "04:00", label: "Giờ cắt ngày bán hàng" },
  "day.timezone": { schema: z.string(), default: "Asia/Ho_Chi_Minh", label: "Múi giờ" },
  // Đăng nhập (0.3.4)
  "auth.maxFailedAttempts": {
    schema: z.number().int().min(3).max(20),
    default: 5,
    label: "Số lần nhập sai PIN trước khi khóa",
  },
  "auth.lockMinutes": {
    schema: z.number().int().min(1).max(240),
    default: 15,
    label: "Số phút khóa tạm",
  },
  "auth.sessionHours": {
    schema: z.number().int().min(1).max(720),
    default: 24,
    label: "Phiên đăng nhập kéo dài (giờ)",
  },
  // Thuế GTGT (KE-HOACH 5.3; trang cài đặt thuế ở 1B.2.7). Thuế suất tính bằng phần vạn: 800 = 8%.
  "tax.method": {
    schema: z.enum(["DIRECT", "DEDUCTION"]),
    default: "DEDUCTION",
    label: "Phương pháp tính thuế",
  },
  "tax.pricesIncludeTax": { schema: z.boolean(), default: true, label: "Giá bán đã gồm thuế" },
  "tax.defaultRate": {
    schema: z.number().int().min(0).max(1000),
    default: 800,
    label: "Thuế suất chung",
  },
  "tax.rateAfter": {
    schema: z.number().int().min(0).max(1000),
    default: 1000,
    label: "Thuế suất chung từ ngày đổi",
  },
  "tax.switchDay": {
    schema: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal("")]),
    default: "2027-01-01",
    label: "Ngày đổi thuế suất chung",
  },
  // Làm tròn tổng tiền (1B.2.6): 0 là không làm tròn
  "rounding.step": {
    schema: z.number().int().min(0).max(10000),
    default: 0,
    label: "Làm tròn tới",
  },
  "rounding.mode": {
    schema: z.enum(["nearest", "up", "down"]),
    default: "nearest",
    label: "Cách làm tròn",
  },
  // Ngưỡng báo cáo dấu hiệu bất thường (2.10.3, quyết định 90)
  "anomaly.provisionalPrints": {
    schema: z.number().int().min(2).max(20),
    default: 2,
    label: "Dấu hiệu bất thường: in tạm tính từ (lần)",
  },
  "anomaly.openMinutes": {
    schema: z.number().int().min(30).max(1440),
    default: 180,
    label: "Dấu hiệu bất thường: đơn mở quá (phút)",
  },
  "anomaly.rateTimes": {
    schema: z.number().min(1.1).max(20),
    default: 2,
    label: "Dấu hiệu bất thường: tỷ lệ hủy, giảm giá gấp (lần)",
  },
  // Hạn mức giảm giá thu ngân tự làm không cần PIN quản lý (KE-HOACH 5.6, 1B.2.2, 1B.2.3).
  // Chỉ áp cho người có quyền giảm giá ở mức "cần PIN quản lý"; 0 là mọi lần giảm đều cần PIN.
  "discount.itemPercent": {
    schema: z.number().int().min(0).max(100),
    default: 0,
    label: "Thu ngân tự giảm giá món tới (%)",
  },
  "discount.itemAmount": {
    schema: z.number().int().min(0).max(100_000_000),
    default: 0,
    label: "Thu ngân tự giảm giá món tới (đồng)",
  },
  "discount.orderPercent": {
    schema: z.number().int().min(0).max(100),
    default: 0,
    label: "Thu ngân tự giảm giá cả đơn tới (%)",
  },
  "discount.orderAmount": {
    schema: z.number().int().min(0).max(100_000_000),
    default: 0,
    label: "Thu ngân tự giảm giá cả đơn tới (đồng)",
  },
  // Gọi món, bếp (1A.4.9, 1A.4.14, 1A.4.21)
  "order.newItemsFirst": {
    schema: z.boolean(),
    default: false,
    label: "Món mới gọi hiện ở đầu đơn",
  },
  "order.autoSendOnProvisional": {
    schema: z.boolean(),
    default: true,
    label: "Tự gửi bếp món chưa gửi khi in tạm tính",
  },
  "order.autoSendOnPayment": {
    schema: z.boolean(),
    default: true,
    label: "Tự gửi bếp món chưa gửi khi thanh toán",
  },
  "kitchen.screenEnabled": {
    schema: z.boolean(),
    default: true,
    label: "Dùng màn hình bếp",
  },
  "kitchen.printEnabled": {
    schema: z.boolean(),
    default: true,
    label: "In phiếu bếp toàn quán",
  },
  // Tùy chọn in bếp (1A.3.3): món trong combo về khu chế biến của từng món, hay cả combo về một khu
  "kitchen.splitCombo": {
    schema: z.boolean(),
    default: true,
    label: "Tách món trong combo về đúng khu chế biến",
  },
  // Phiếu báo bếp khi chuyển, ghép, tách bàn (1B.1.9); thu ngân vẫn bỏ chọn được từng lần
  "kitchen.tableNotice": {
    schema: z.boolean(),
    default: true,
    label: "Báo bếp khi chuyển, ghép, tách bàn",
  },
  "kitchen.remindMinutes": {
    schema: z.number().int().min(0).max(240),
    default: 20,
    label: "Nhắc món làm lâu sau (phút)",
  },
  // Thực đơn (1A.4.20): giờ tự mở lại món hết tạm thời mỗi ngày; để trống là theo giờ cắt ngày
  "menu.soldOutResetAt": {
    schema: z.union([hhmm, z.literal("")]),
    default: "",
    label: "Giờ tự mở lại món hết",
  },
  // Thanh toán (1B.3.6, 1B.3.13): hình thức và số tiền mặc định, két tiền, in hóa đơn
  "payment.defaultMethod": {
    schema: z.enum(["CASH", "BANK", "CARD"]),
    default: "CASH",
    label: "Hình thức thanh toán mặc định",
  },
  "payment.defaultAmount": {
    schema: z.enum(["exact", "empty"]),
    default: "exact",
    label: "Số tiền khách trả mặc định",
  },
  "payment.openDrawerOnCash": {
    schema: z.boolean(),
    default: true,
    label: "Tự mở két khi thu tiền mặt",
  },
  "receipt.autoPrint": {
    schema: z.boolean(),
    default: true,
    label: "Tự in hóa đơn khi thu đủ tiền",
  },
  // Nơi in của quầy (KE-HOACH quyết định 114): máy chủ trên VPS không thấy máy in trong quán,
  // nên mặc định dùng hộp thoại in của trình duyệt trên máy thu ngân.
  "receipt.printVia": {
    schema: z.enum(["browser", "printer"]),
    default: "browser",
    label: "In hóa đơn, tạm tính bằng",
  },
  // Phiếu chờ trạm in quá lâu thì dừng lại hỏi thu ngân (KE-HOACH quyết định 124)
  "print.staleMinutes": {
    schema: z.number().int().min(1).max(240),
    default: 10,
    label: "Phiếu chờ trạm in quá (phút) thì hỏi lại",
  },
  "receipt.browserPaper": {
    schema: z.union([z.literal(80), z.literal(58)]),
    default: 80,
    label: "Khổ giấy khi in từ trình duyệt (mm)",
  },
  "receipt.copies": {
    schema: z.number().int().min(1).max(3),
    default: 1,
    label: "Số liên hóa đơn",
  },
  "auth.idleLockMinutes": {
    schema: z.number().int().min(0).max(240),
    default: 0,
    label: "Tự khóa màn hình sau (phút, 0 là không)",
  },
  // Hóa đơn điện tử (2.1, KE-HOACH 5.5 "Quy tắc phát hành"). "off": chưa gửi đi, hóa đơn giữ chờ gửi;
  // "mock": nhà cung cấp Thử nghiệm. Nhà cung cấp thật thêm vào đây khi có tài khoản (2.1.1).
  "einvoice.provider": {
    schema: z.enum(["off", "mock"]),
    default: "off",
    label: "Nhà cung cấp hóa đơn điện tử",
  },
  "einvoice.mockMode": {
    schema: z.enum(["success", "network-error", "data-error"]),
    default: "success",
    label: "Chế độ của nhà cung cấp Thử nghiệm",
  },
  "einvoice.deadline": {
    schema: z.enum(["same-day", "next-working-day"]),
    default: "same-day",
    label: "Hạn gửi hóa đơn điện tử",
  },
  "einvoice.warnHours": {
    schema: z.number().int().min(1).max(23),
    default: 3,
    label: "Báo sắp quá hạn trước (giờ)",
  },
  "einvoice.lookupPortal": {
    schema: z.union([z.url({ protocol: /^https?$/ }), z.literal("")]),
    default: "",
    label: "Trang tra cứu hóa đơn của nhà cung cấp",
  },
  // Sao lưu (1B.7.1, KE-HOACH 5.10). Sao lưu đêm luôn bật; thư mục trên máy chủ ở BACKUP_DIR của .env.
  "backup.externalDir": {
    schema: z
      .string()
      .trim()
      .max(500)
      .refine((v) => v === "" || /^([A-Za-z]:[\\/]|\/|\\\\)/.test(v), "Nhập đường dẫn đầy đủ"),
    default: "",
    label: "Thư mục trên ổ cứng ngoài",
  },
  "backup.keep": {
    schema: z.number().int().min(7).max(90),
    default: 30,
    label: "Số bản sao lưu giữ lại",
  },
  "backup.afterShiftClose": {
    schema: z.boolean(),
    default: true,
    label: "Sao lưu sau mỗi lần kết ca",
  },
} as const;

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS)[K]["schema"]>;
export type SettingsMap = { [K in SettingKey]: SettingValue<K> };

export function isSettingKey(key: string): key is SettingKey {
  return key in SETTINGS;
}

export function defaultSettings(): SettingsMap {
  const out: Record<string, unknown> = {};
  for (const [k, def] of Object.entries(SETTINGS)) out[k] = def.default;
  return out as SettingsMap;
}
