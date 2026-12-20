export const MAX_ORDER_TABLES = 20;

/** Bàn được chọn đầu tiên là bàn chính. Khi ghi cùng lúc, các dòng mặc định
 * có cùng joinedAt nên cần giữ thứ tự cả khi chuyển một bàn sang chỗ khác. */
export function orderedSeats(tableIds: string[], lastJoinedAt?: Date) {
  const start = Math.max(Date.now(), (lastJoinedAt?.getTime() ?? 0) + 1);
  return tableIds.map((tableId, i) => ({ tableId, joinedAt: new Date(start + i) }));
}
