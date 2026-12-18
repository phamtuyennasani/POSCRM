// Tên gọi của đơn, dùng chung máy chủ và giao diện: mọi màn hình, phiếu in gọi một đơn bằng cùng một tên.

export interface OrderNameParts {
  code: string;
  type: string;
  queueNumber?: number | null;
  /** Đơn từ app giao đồ ăn (2.7.1): tên app, mã đơn trên app */
  channelName?: string | null;
  appOrderCode?: string | null;
}

/** Cột của đơn cần đọc để gọi tên. */
export const ORDER_NAME_SELECT = {
  code: true,
  type: true,
  queueNumber: true,
  channelName: true,
  appOrderCode: true,
} as const;

/** "GrabFood · GF-123"; không phải đơn app thì trả về null. */
export function appOrderName(o: {
  channelName?: string | null;
  appOrderCode?: string | null;
}): string | null {
  return o.appOrderCode ? `${o.channelName ?? "App"} · ${o.appOrderCode}` : null;
}

/** Tên của đơn không ngồi bàn: "GrabFood · GF-123", "Mang về #12", "Mang về DH-000012". */
export function awayOrderName(o: OrderNameParts): string {
  const app = appOrderName(o);
  if (app) return app;
  if (o.type === "DELIVERY") return `Giao đi ${o.code}`;
  return o.queueNumber ? `Mang về #${o.queueNumber}` : `Mang về ${o.code}`;
}
