import { z } from "zod";
import { api, readJson, xlsxResponse } from "@/server/api";
import { actorOf } from "@/server/auth";
import { badRequest, forbidden } from "@/lib/errors";
import { prisma } from "@/lib/db";
import { mapLimit } from "@/lib/map-limit";
import { P } from "@/modules/auth/permissions";
import { writeAudit } from "@/modules/audit/audit";
import { dayReport, today } from "@/modules/reports/sales";
import { reportWorkbook } from "@/modules/reports/excel";
import { mergeSales, totalsOnly } from "@/modules/reports/merge";
import { printSalesReport } from "@/modules/reports/print";
import { dayKeySchema } from "@/modules/reports/shared";

// Báo cáo cuối ngày (1B.5.3): chỉ người xem được báo cáo cả quán (quản lý, chủ quán).
const DENIED = "Báo cáo cả ngày chỉ quản lý, chủ quán xem được. Xem báo cáo ca của bạn.";

// Xem gộp: mỗi chi nhánh tính ngày bán hàng theo giờ cắt ngày của mình rồi cộng lại.
export const GET = api({ total: true }, async ({ req, branches, meta }) => {
  const full = branches.filter((b) => b.grants[P.REPORT] === "ALL");
  if (!full.length) throw forbidden(DENIED);
  const sp = new URL(req.url).searchParams;
  const raw = sp.get("day");
  const parsed = raw ? dayKeySchema.safeParse(raw) : null;
  if (parsed && !parsed.success) throw badRequest("Ngày không hợp lệ");
  const parts = await mapLimit(full, async (b) => ({
    branchId: b.branchId,
    data: await dayReport(b.branchId, parsed?.data ?? (await today(b.branchId))),
  }));
  const report = mergeSales(parts);
  if (sp.get("export") !== "xlsx")
    return { report: totalsOnly(report), today: await today(full[0].branchId) };
  for (const b of full)
    await writeAudit(prisma, actorOf(b, meta), {
      action: "data.export",
      entityType: "report",
      entityLabel: `Báo cáo cuối ngày ${report.day}`,
    });
  const names = new Map(full.map((b) => [b.branchId, b.branchName]));
  return xlsxResponse(
    await reportWorkbook(report, parts.length > 1 ? (id) => names.get(id) ?? "" : undefined),
    `bao-cao-ngay-${report.day}.xlsx`,
  );
});

// In ra máy in của một chi nhánh nên lệnh in luôn phải ghi rõ chi nhánh.
export const POST = api({}, async ({ req, user, actor }) => {
  if (user.grants[P.REPORT] !== "ALL") throw forbidden(DENIED);
  const { day } = await readJson(req, z.object({ day: dayKeySchema }));
  return printSalesReport(actor, await dayReport(user.branchId, day));
});
