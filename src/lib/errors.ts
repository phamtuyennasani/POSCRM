// Lỗi nghiệp vụ dùng chung. API trả về dạng JSON thống nhất (0.3.10):
//   { "error": { "code": "FORBIDDEN", "message": "...", "details": ... } }

export type ErrorCode =
  | "BAD_REQUEST"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "APPROVAL_REQUIRED"
  | "DEVICE_PENDING"
  | "AGENT_REVOKED"
  | "NOT_FOUND"
  | "CONFLICT"
  | "VERSION_CONFLICT"
  | "LOCKED"
  | "RULE_VIOLATION"
  | "INTERNAL";

const STATUS: Record<ErrorCode, number> = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  APPROVAL_REQUIRED: 403,
  DEVICE_PENDING: 403,
  AGENT_REVOKED: 401,
  NOT_FOUND: 404,
  CONFLICT: 409,
  VERSION_CONFLICT: 409,
  LOCKED: 423,
  RULE_VIOLATION: 422,
  INTERNAL: 500,
};

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.code = code;
    this.status = STATUS[code];
    this.details = details;
  }
}

export const badRequest = (m: string, d?: unknown) => new AppError("BAD_REQUEST", m, d);
export const unauthorized = (m = "Phiên đăng nhập đã hết, vui lòng đăng nhập lại") =>
  new AppError("UNAUTHORIZED", m);
export const forbidden = (m = "Bạn không có quyền làm thao tác này") =>
  new AppError("FORBIDDEN", m);
export const notFound = (m = "Không tìm thấy dữ liệu") => new AppError("NOT_FOUND", m);
export const conflict = (m: string, d?: unknown) => new AppError("CONFLICT", m, d);
export const ruleViolation = (m: string, d?: unknown) => new AppError("RULE_VIOLATION", m, d);

export function isAppError(e: unknown): e is AppError {
  return e instanceof AppError;
}
