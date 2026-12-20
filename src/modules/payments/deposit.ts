// Chỉ đọc các khoản cọc còn hiệu lực. Khoản cọc đã áp dụng cũng nằm trong paidTotal.
export const depositRelations = {
  reservation: { select: { deposits: { select: { amount: true } } } },
  payments: { where: { kind: "DEPOSIT", voidedAt: null }, select: { amount: true, kind: true } },
} as const;

export function depositSummary(order: {
  total: number;
  paidTotal: number;
  reservation: { deposits: { amount: number }[] } | null;
  payments: { kind: string; amount: number }[];
}) {
  const entries = order.reservation?.deposits ?? [];
  const received = entries.reduce((s, d) => s + Math.max(0, d.amount), 0);
  const returned = entries.reduce((s, d) => s + Math.max(0, -d.amount), 0);
  const applied = order.payments.reduce((s, p) => s + (p.kind === "DEPOSIT" ? p.amount : 0), 0);
  const pending = Math.max(0, received - returned - applied);
  const balance = Math.max(0, order.total - order.paidTotal);
  return {
    received,
    applied,
    pending,
    paidOther: order.paidTotal - applied,
    due: Math.max(0, balance - pending),
    // Sau khi chốt, giữ số đã hoàn trên các bản in lại.
    excess: returned + Math.max(0, pending - balance),
  };
}
