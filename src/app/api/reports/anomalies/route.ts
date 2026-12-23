import { reportApi } from "@/server/reports-api";
import { anomalyReport } from "@/modules/reports/anomalies";
import { mergeAnomalies } from "@/modules/reports/merge";
import { anomalyWorkbook } from "@/modules/reports/ops-excel";
import { LINE_LIMIT } from "@/modules/reports/ops-shared";

// Dấu hiệu bất thường theo kỳ (2.10.3).
export const GET = reportApi({
  name: "Dấu hiệu bất thường",
  file: "dau-hieu-bat-thuong",
  load: anomalyReport,
  merge: mergeAnomalies,
  workbook: anomalyWorkbook,
  trim: (r) => ({
    ...r,
    events: r.events.slice(0, LINE_LIMIT),
    rates: {
      actor: r.rates.actor.slice(0, LINE_LIMIT),
      staff: r.rates.staff.slice(0, LINE_LIMIT),
    },
  }),
});
