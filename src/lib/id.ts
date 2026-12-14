import { monotonicFactory, decodeTime, isValid } from "ulid";

// Mã định danh ULID (0.2.3, KE-HOACH mục 4): 26 ký tự, không trùng giữa các máy chủ,
// sắp xếp theo thời gian tạo. Dùng bộ sinh "đơn điệu" để các mã sinh trong cùng một
// mili giây vẫn tăng dần.
const next = monotonicFactory();

export function newId(): string {
  return next();
}

export function idTime(id: string): Date {
  return new Date(decodeTime(id));
}

export function isId(value: unknown): value is string {
  return typeof value === "string" && value.length === 26 && isValid(value);
}
