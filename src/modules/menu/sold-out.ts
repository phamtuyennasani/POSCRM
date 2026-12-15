// Hết món tạm thời (1A.4.20, 2.3.6). Dùng chung máy chủ và màn hình.
// "Giữ tới khi mở lại" lưu bằng một mốc rất xa để mọi chỗ kiểm tra "hết tới lúc nào" vẫn đúng.
export const SOLD_OUT_MANUAL_UNTIL = new Date("2100-01-01T00:00:00.000Z");

export function isManualSoldOut(until: Date | string | null | undefined): boolean {
  if (!until) return false;
  return new Date(until).getTime() >= SOLD_OUT_MANUAL_UNTIL.getTime();
}
