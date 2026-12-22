import { z } from "zod";
import { api, readJson, xlsxResponse } from "@/server/api";
import { forbidden } from "@/lib/errors";
import { prisma } from "@/lib/db";
import { P } from "@/modules/auth/permissions";
import { writeAudit } from "@/modules/audit/audit";
import { createRefund, listRefunds } from "@/modules/refunds/refunds";
import { refundsWorkbook } from "@/modules/reports/excel";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";

// Danh sách phiếu hoàn (2.2.5): cần quyền xem báo cáo; "của mình" chỉ thấy phiếu mình lập.
export const GET = api({}, async ({ req, user, actor }) => {
  const scope = user.grants[P.REPORT];
  if (!scope) throw forbidden("Bạn không có quyền xem phiếu hoàn tiền");
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const result = await listRefunds(user.branchId, sp, {
    onlyUser: scope === "OWN" ? user.userId : undefined,
    all: sp.export === "xlsx",
  });
  if (sp.export !== "xlsx") return result;
  await writeAudit(prisma, actor, {
    action: "data.export",
    entityType: "refunds",
    entityLabel: `Danh sách phiếu hoàn tiền (${result.rows.length} dòng)`,
  });
  const name = result.from === result.to ? result.from : `${result.from}_${result.to}`;
  return xlsxResponse(await refundsWorkbook(result.rows), `phieu-hoan-tien-${name}.xlsx`);
});

// Lập phiếu hoàn (2.2.3): quyền hoàn tiền, thu ngân cần PIN quản lý; kiểm tra ở createRefund.
export const POST = api({ permission: P.REFUND }, async ({ req, actor, auth }) =>
  createRefund(
    actor,
    auth?.approvedBy ?? null,
    await readJson(req, z.unknown()),
    idempotencyKeyFrom(req),
  ),
);
