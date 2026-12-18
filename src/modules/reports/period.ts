import "server-only";
import { badRequest } from "@/lib/errors";
import { dayRange, today } from "./sales";
import { MAX_PERIOD_DAYS, periodDays, periodSchema, type Period } from "./ops-shared";

/** Kỳ báo cáo từ tham số ?from&to (ngày bán hàng): bỏ trống là hôm nay, nhập ngược thì tự đổi lại. */
export async function resolvePeriod(
  branchId: string,
  raw: unknown,
): Promise<Period & { today: string; start: Date; end: Date }> {
  const f = periodSchema.parse(raw);
  const now = await today(branchId);
  const a = f.from ?? f.to ?? now;
  const b = f.to ?? f.from ?? now;
  const period = a <= b ? { from: a, to: b } : { from: b, to: a };
  if (periodDays(period) > MAX_PERIOD_DAYS) throw badRequest("Chọn kỳ dài tối đa một năm");
  return { ...period, today: now, ...(await dayRange(branchId, period.from, period.to)) };
}
