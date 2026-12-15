import { z } from "zod";
import { api, readJson, xlsxResponse } from "@/server/api";
import { badRequest, forbidden } from "@/lib/errors";
import { prisma } from "@/lib/db";
import { P } from "@/modules/auth/permissions";
import { writeAudit } from "@/modules/audit/audit";
import { dayReport, today } from "@/modules/reports/sales";
import { reportWorkbook } from "@/modules/reports/excel";
import { printSalesReport } from "@/modules/reports/print";
import { dayKeySchema } from "@/modules/reports/shared";

// Báo cáo cuối ngày (1B.5.3): chỉ người xem được báo cáo cả quán (quản lý, chủ quán).
function requireAll(grants: Record<string, string>) {
  if (grants[P.REPORT] !== "ALL")
    throw forbidden("Báo cáo cả ngày chỉ quản lý, chủ quán xem được. Xem báo cáo ca của bạn.");
}

export const GET = api({}, async ({ req, user, actor }) => {
  requireAll(user.grants);
  const sp = new URL(req.url).searchParams;
  const raw = sp.get("day");
  const parsed = raw ? dayKeySchema.safeParse(raw) : null;
  if (parsed && !parsed.success) throw badRequest("Ngày không hợp lệ");
  const day = parsed?.data ?? (await today(user.branchId));
  const report = await dayReport(user.branchId, day);
  if (sp.get("export") !== "xlsx") return { report, today: await today(user.branchId) };
  await writeAudit(prisma, actor, {
    action: "data.export",
    entityType: "report",
    entityLabel: `Báo cáo cuối ngày ${day}`,
  });
  return xlsxResponse(await reportWorkbook(report), `bao-cao-ngay-${day}.xlsx`);
});

export const POST = api({}, async ({ req, user, actor }) => {
  requireAll(user.grants);
  const { day } = await readJson(req, z.object({ day: dayKeySchema }));
  return printSalesReport(actor, await dayReport(user.branchId, day));
});
