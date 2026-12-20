/** Đối soát theo ca thu cọc và ca áp dụng vào đơn. Không cộng lại vào két hay doanh thu. */
export interface ShiftDeposits {
  // Không suy ngược số dư của ca cũ từ trạng thái đặt bàn hôm nay.
  held?: { total: number; bookings: number };
  receivedCash: number;
  receivedBank: number;
  appliedPrevious: number;
  appliedCurrent: number;
  appliedUnknown: number;
  reversedPrevious: number;
  returnedCash: number;
  returnedBank: number;
}

type DepositEntry = {
  shiftId: string;
  kind: string;
  method: string;
  amount: number;
  reservation: { orderId: string | null };
};

export function reconcileDeposits(
  shiftId: string,
  entries: DepositEntry[],
  applied: Map<string, number>,
  reversedPrevious: number,
): ShiftDeposits {
  const totals: ShiftDeposits = {
    receivedCash: 0,
    receivedBank: 0,
    appliedPrevious: 0,
    appliedCurrent: 0,
    appliedUnknown: 0,
    reversedPrevious,
    returnedCash: 0,
    returnedBank: 0,
  };
  const sources = new Map<string, { previous: number; current: number }>();
  for (const d of entries) {
    const here = d.shiftId === shiftId;
    if (d.kind === "RETURN" && here) {
      if (d.method === "CASH") totals.returnedCash -= d.amount;
      if (d.method === "BANK") totals.returnedBank -= d.amount;
    }
    if (d.kind !== "RECEIVE") continue;
    if (here) {
      if (d.method === "CASH") totals.receivedCash += d.amount;
      if (d.method === "BANK") totals.receivedBank += d.amount;
    }
    const id = d.reservation.orderId;
    if (!id || !applied.has(id)) continue;
    const source = sources.get(id) ?? { previous: 0, current: 0 };
    if (here) source.current += d.amount;
    else source.previous += d.amount;
    sources.set(id, source);
  }

  // Chỉ nhận cọc trước khi nhận bàn. Nếu có cọc bổ sung, dùng cọc cũ trước.
  for (const [id, amount] of applied) {
    const source = sources.get(id);
    const previous = Math.min(amount, source?.previous ?? 0);
    const current = Math.min(amount - previous, source?.current ?? 0);
    totals.appliedPrevious += previous;
    totals.appliedCurrent += current;
    // Bản ghi cũ có thể mất liên kết đặt bàn khi hủy đơn ở ca sau.
    totals.appliedUnknown += amount - previous - current;
  }
  return totals;
}

export function hasAppliedDeposit(d?: ShiftDeposits) {
  return !!d && (d.appliedPrevious > 0 || d.appliedCurrent > 0 || d.appliedUnknown > 0);
}

export function heldDepositRow(d?: ShiftDeposits) {
  if (!d?.held) return null;
  return {
    label: "Tổng cọc đang giữ",
    amount: d.held.total,
    caption: `Khách chưa đến · ${d.held.bookings} phiếu có cọc`,
  };
}

export const DEPOSIT_NOTE = "Cọc đã trừ không cộng lại vào két.";

/** Dùng cùng nhãn và thứ tự trên phiếu giấy, màn kết ca và lịch sử ca. */
export function shiftDepositRows(d?: ShiftDeposits, showReceived = true, showApplied = true) {
  const rows: { label: string; amount: number; bold?: boolean }[] = [];
  if (!d) return rows;
  const received = d.receivedCash + d.receivedBank;
  const hasReceipts = received || d.returnedCash || d.returnedBank;
  const hasApplications = hasAppliedDeposit(d) || d.reversedPrevious;
  if (!(showReceived && hasReceipts) && !(showApplied && hasApplications)) return rows;
  if (showReceived) {
    rows.push({ label: "Cọc nhận trong ca", amount: received, bold: true });
    if (d.receivedCash) rows.push({ label: "· Tiền mặt (phiếu thu)", amount: d.receivedCash });
    if (d.receivedBank) rows.push({ label: "· Chuyển khoản", amount: d.receivedBank });
    if (d.returnedCash) rows.push({ label: "Hoàn cọc tiền mặt", amount: -d.returnedCash });
    if (d.returnedBank) rows.push({ label: "Hoàn cọc chuyển khoản", amount: -d.returnedBank });
  }
  if (showApplied) {
    rows.push({ label: "Cọc ca trước đã trừ", amount: d.appliedPrevious, bold: true });
    if (d.appliedCurrent) rows.push({ label: "Cọc ca này đã trừ", amount: d.appliedCurrent });
    if (d.appliedUnknown) rows.push({ label: "Cọc đã trừ chưa rõ ca", amount: d.appliedUnknown });
    if (d.reversedPrevious)
      rows.push({ label: "Hủy trừ cọc ca trước", amount: -d.reversedPrevious });
  }
  return rows;
}
