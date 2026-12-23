import { reportApi } from "@/server/reports-api";
import { salesAnalysis } from "@/modules/reports/analysis";
import { mergeAnalysis, sumAreas } from "@/modules/reports/merge";
import { salesWorkbook } from "@/modules/reports/ops-excel";

// Bán hàng theo kỳ (2.10.1) và tiền còn lại theo kênh (2.10.4).
export const GET = reportApi({
  name: "Bán hàng theo kỳ",
  file: "ban-hang",
  load: salesAnalysis,
  merge: mergeAnalysis,
  workbook: salesWorkbook,
  trim: sumAreas,
});
