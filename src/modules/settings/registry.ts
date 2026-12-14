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
  // Thực đơn (1A.4.20): giờ tự mở lại món hết tạm thời mỗi ngày; để trống là theo giờ cắt ngày
  "menu.soldOutResetAt": {
    schema: z.union([hhmm, z.literal("")]),
    default: "",
    label: "Giờ tự mở lại món hết",
  },
  "auth.idleLockMinutes": {
    schema: z.number().int().min(0).max(240),
    default: 0,
    label: "Tự khóa màn hình sau (phút, 0 là không)",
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
