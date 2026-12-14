import "server-only";
import { prisma, type Tx, transaction } from "@/lib/db";

// Bộ đếm mã chứng từ theo chi nhánh và ngày (0.2.7).
// Một câu lệnh duy nhất vừa tạo vừa tăng số, khóa dòng tới khi giao dịch kết thúc,
// nên nhiều máy xin mã cùng lúc không bao giờ nhận trùng số.

async function bump(tx: Tx, branchId: string, key: string, period: string): Promise<number> {
  await tx.$executeRaw`INSERT INTO sequences (branch_id, \`key\`, period, value)
    VALUES (${branchId}, ${key}, ${period}, LAST_INSERT_ID(1))
    ON DUPLICATE KEY UPDATE value = LAST_INSERT_ID(value + 1)`;
  const rows = await tx.$queryRaw<{ v: bigint | number }[]>`SELECT LAST_INSERT_ID() AS v`;
  return Number(rows[0].v);
}

/**
 * Lấy số kế tiếp. Nếu truyền `tx` thì dùng chung giao dịch của lệnh gọi
 * (mã chỉ được giữ khi cả giao dịch thành công).
 */
export async function nextSequence(
  branchId: string,
  key: string,
  period = "",
  tx?: Tx,
): Promise<number> {
  if (tx) return bump(tx, branchId, key, period);
  return transaction((t) => bump(t, branchId, key, period));
}

/** Định dạng mã hiển thị, ví dụ "HD-000318"; có tiền tố chi nhánh khi quán có nhiều chi nhánh. */
export function formatDocCode(key: string, n: number, branchPrefix = "", width = 6): string {
  return `${branchPrefix ? `${branchPrefix}-` : ""}${key}-${String(n).padStart(width, "0")}`;
}

export { prisma };
