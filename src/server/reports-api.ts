import "server-only";
import { prisma } from "@/lib/db";
import { writeAudit } from "@/modules/audit/audit";
import { P } from "@/modules/auth/permissions";
import type { Period } from "@/modules/reports/ops-shared";
import { api, xlsxResponse } from "./api";
import { requireFullReport } from "./recon-api";

/**
 * API của một báo cáo vận hành (2.10): ?from&to là ngày bán hàng, thêm export=xlsx để tải Excel.
 * `trim` bỏ bớt phần dài trước khi trả về màn hình; file Excel luôn đủ.
 */
export function reportApi<T extends Period>(opts: {
  name: string;
  file: string;
  load: (branchId: string, raw: unknown) => Promise<T>;
  workbook: (r: T) => Promise<Buffer>;
  trim?: (r: T) => T;
}) {
  return api({ permission: P.REPORT }, async ({ req, user, actor }) => {
    requireFullReport(user, opts.name);
    const sp = Object.fromEntries(new URL(req.url).searchParams);
    const report = await opts.load(user.branchId, sp);
    if (sp.export !== "xlsx") return opts.trim ? opts.trim(report) : report;
    await writeAudit(prisma, actor, {
      action: "data.export",
      entityType: "report",
      entityLabel: `${opts.name} ${report.from} đến ${report.to}`,
    });
    return xlsxResponse(
      await opts.workbook(report),
      `${opts.file}-${report.from}_${report.to}.xlsx`,
    );
  });
}
