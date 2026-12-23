import "server-only";

// Thu ngân đang nhập thông tin hóa đơn công ty cho đơn: tiền về lúc này thì khoan tự ghi thu, vì đơn đóng
// lại là hóa đơn điện tử được lập ngay với người mua đang có. Một máy chủ nên giữ trong bộ nhớ là đủ,
// giống bộ phát sự kiện. Màn thanh toán báo lại đều đặn; máy tắt ngang thì tự hết hiệu lực.
const TTL = 90_000;
const g = globalThis as unknown as { __poscrmHolds?: Map<string, number> };
const holds = (g.__poscrmHolds ??= new Map<string, number>());

export function holdOrder(orderId: string, on: boolean, now = Date.now()) {
  for (const [id, until] of holds) if (until <= now) holds.delete(id);
  if (on) holds.set(orderId, now + TTL);
  else holds.delete(orderId);
}

export const isHeld = (orderId: string, now = Date.now()) => (holds.get(orderId) ?? 0) > now;
