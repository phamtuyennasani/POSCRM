// Dùng cùng định dạng ký trên điện thoại và máy chủ. Không ghi thông tin xác thực vào nhật ký.
export const CLOCK_STEP = 30_000;
export const CLOCK_GRACE = 120_000;
export const PHOTO_DAYS = 30;
export const MAX_JPEG = 320 * 1024;

export function clockMessage(pass: string, username: string, id = "", action = "", photo = "") {
  return JSON.stringify([
    "poscrm.clock.v1",
    pass,
    username.trim().toLowerCase(),
    id,
    action,
    photo,
  ]);
}

export interface ClockShift {
  id: string;
  name: string;
  day: string;
  start: number;
  end: number;
  action: "IN" | "OUT" | "DONE";
}
export type ClockLookup =
  { code: string; pending: true } | { code: string; pending: false; rows: ClockShift[] };
export type ClockDeviceRow = {
  id: string;
  name: string;
  code: string;
  state: string;
  createdAt: string;
};
