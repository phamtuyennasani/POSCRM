import "server-only";
import { prisma } from "@/lib/db";
import { forbidden } from "@/lib/errors";
import { mapLimit } from "@/lib/map-limit";
import { writeAudit } from "@/modules/audit/audit";
import { hasFull, P } from "@/modules/auth/permissions";
import type { BranchLabel } from "@/modules/reports/excel";
import type { Period } from "@/modules/reports/ops-shared";
import { api, xlsxResponse } from "./api";
import { actorOf } from "./auth";

/**
 * API của một báo cáo vận hành (2.10): ?from&to là ngày bán hàng, thêm export=xlsx để tải Excel.
 * Xem gộp thì mỗi chi nhánh tính riêng bằng `load` (theo giờ cắt ngày của nơi đó) rồi `merge` cộng lại.
 * `trim` bỏ bớt phần dài trước khi trả về màn hình; file Excel luôn đủ.
 */
export function reportApi<T extends Period>(opts: {
  name: string;
  file: string;
  load: (branchId: string, raw: unknown) => Promise<T>;
  merge: (parts: { branchId: string; data: T }[]) => T;
  workbook: (r: T, branchName?: BranchLabel) => Promise<Buffer>;
  trim?: (r: T) => T;
}) {
  return api({ permission: P.REPORT, total: true }, async ({ req, branches, meta }) => {
    const full = branches.filter((b) => hasFull(b.grants, P.REPORT));
    if (!full.length) throw forbidden(`${opts.name} cần quyền xem báo cáo của cả quán`);
    const sp = Object.fromEntries(new URL(req.url).searchParams);
    const parts = await mapLimit(full, async (b) => ({
      branchId: b.branchId,
      data: await opts.load(b.branchId, sp),
    }));
    const merged = parts.length > 1;
    const report = merged ? opts.merge(parts) : parts[0].data;
    if (sp.export !== "xlsx") return opts.trim ? opts.trim(report) : report;
    // Tệp gộp chứa số của từng nơi nên nhật ký nơi nào cũng ghi lần xuất này
    for (const b of full)
      await writeAudit(prisma, actorOf(b, meta), {
        action: "data.export",
        entityType: "report",
        entityLabel: `${opts.name} ${report.from} đến ${report.to}`,
      });
    const names = new Map(full.map((b) => [b.branchId, b.branchName]));
    return xlsxResponse(
      await opts.workbook(report, merged ? (id) => names.get(id) ?? "" : undefined),
      `${opts.file}-${report.from}_${report.to}.xlsx`,
    );
  });
}
