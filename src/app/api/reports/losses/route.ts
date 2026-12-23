import { reportApi } from "@/server/reports-api";
import { lossReport } from "@/modules/reports/losses";
import { mergeLosses } from "@/modules/reports/merge";
import { lossWorkbook } from "@/modules/reports/ops-excel";
import { LINE_LIMIT, type LossPart } from "@/modules/reports/ops-shared";

const cut = <T extends LossPart>(p: T): T => ({ ...p, lines: p.lines.slice(0, LINE_LIMIT) });

// Hủy món, giảm giá, hoàn tiền theo kỳ (2.10.2).
export const GET = reportApi({
  name: "Hủy món, giảm giá, hoàn tiền",
  file: "huy-giam-hoan",
  load: lossReport,
  merge: mergeLosses,
  workbook: lossWorkbook,
  trim: (r) => ({
    ...r,
    cancels: cut(r.cancels),
    cancelledOrders: r.cancelledOrders.slice(0, LINE_LIMIT),
    returns: cut(r.returns),
    discounts: cut(r.discounts),
    prices: cut(r.prices),
    refunds: cut(r.refunds),
  }),
});
