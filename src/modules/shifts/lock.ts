import "server-only";
import type { Tx } from "@/lib/db";
import { ruleViolation } from "@/lib/errors";

// Khóa ca đang mở trong giao dịch (1B.4.2). Thu tiền khóa chung (nhiều máy thu cùng lúc được),
// kết ca khóa riêng: khoản thu đang ghi dở thì kết ca chờ xong mới tính tiền, kết ca xong thì
// khoản thu sau không còn ca để gắn vào. Không bao giờ có khoản thu rơi vào ca đã kết.

export interface OpenShiftRow {
  id: string;
  code: string;
}

export async function lockOpenShift(
  tx: Tx,
  branchId: string,
  mode: "share" | "update" = "share",
): Promise<OpenShiftRow | null> {
  const rows =
    mode === "share"
      ? await tx.$queryRaw<OpenShiftRow[]>`SELECT id, code FROM shifts
          WHERE branch_id = ${branchId} AND open_slot = 1 FOR SHARE`
      : await tx.$queryRaw<OpenShiftRow[]>`SELECT id, code FROM shifts
          WHERE branch_id = ${branchId} AND open_slot = 1 FOR UPDATE`;
  return rows[0] ?? null;
}

/** Ca đang mở, không có thì báo "Chưa mở ca" (KE-HOACH 5.4: chưa mở ca không thu tiền). */
export async function requireShift(tx: Tx, branchId: string, what = "thu tiền") {
  const shift = await lockOpenShift(tx, branchId);
  if (!shift) throw ruleViolation(`Chưa mở ca. Mở ca trước khi ${what}.`, { shift: "required" });
  return shift;
}
