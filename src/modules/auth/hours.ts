import { isWithinTimeWindow } from "@/lib/business-day";

// Giờ được đăng nhập theo từng người (1B.6.1, KE-HOACH 5.6). Dùng chung cho đăng nhập,
// mở khóa, nhập PIN duyệt và kiểm tra phiên đang mở. Chủ quán không bị giới hạn giờ.

export interface LoginHours {
  loginFrom: string | null;
  loginTo: string | null;
}

export function hasLoginHours(u: LoginHours, roleCode: string | null | undefined): boolean {
  return roleCode !== "OWNER" && !!u.loginFrom && !!u.loginTo;
}

/** Ngoài giờ được đăng nhập (giờ theo múi giờ của quán; khoảng qua nửa đêm được). */
export function outsideLoginHours(
  u: LoginHours,
  roleCode: string | null | undefined,
  at: Date,
  timeZone: string,
): boolean {
  if (!hasLoginHours(u, roleCode)) return false;
  return !isWithinTimeWindow(at, u.loginFrom!, u.loginTo!, timeZone);
}

export function loginHoursText(u: LoginHours): string {
  return u.loginFrom && u.loginTo ? `${u.loginFrom}–${u.loginTo}` : "Không giới hạn";
}
