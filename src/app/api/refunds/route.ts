import { z } from "zod";
import { api, readJson, xlsxResponse } from "@/server/api";
import { forbidden } from "@/lib/errors";
import { P } from "@/modules/auth/permissions";
import { exported } from "@/modules/audit/query";
import { createRefund, listRefundsIn } from "@/modules/refunds/refunds";
import { refundsWorkbook } from "@/modules/reports/excel";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";

// Danh sách phiếu hoàn (2.2.5): cần quyền xem báo cáo; "của mình" chỉ thấy phiếu mình lập. Trang Quản lý đang
// xem tất cả chi nhánh thì danh sách, số tổng và file Excel gộp mọi nơi (quyết định 146).
export const GET = api({ total: true }, async ({ req, branches, actor }) => {
  const scopes = branches.flatMap((b) => {
    const scope = b.grants[P.REPORT];
    return scope
      ? [{ branchId: b.branchId, onlyUser: scope === "OWN" ? b.userId : undefined }]
      : [];
  });
  if (!scopes.length) throw forbidden("Bạn không có quyền xem phiếu hoàn tiền");
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const result = await listRefundsIn(scopes, sp, { all: sp.export === "xlsx" });
  if (sp.export !== "xlsx") return result;
  await exported(actor, scopes, "refunds", (branchId) => {
    const count = result.rows.filter((r) => r.branchId === branchId).length;
    return `Danh sách phiếu hoàn tiền (${count} dòng)`;
  });
  const name = result.from === result.to ? result.from : `${result.from}_${result.to}`;
  const names = new Map(branches.map((b) => [b.branchId, b.branchName]));
  return xlsxResponse(
    await refundsWorkbook(result.rows, scopes.length > 1 ? (id) => names.get(id) ?? "" : undefined),
    `phieu-hoan-tien-${name}.xlsx`,
  );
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
