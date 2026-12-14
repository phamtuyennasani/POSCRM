import ExcelJS from "exceljs";
import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { auditFilterSchema, queryAudit } from "@/modules/audit/query";
import { actionLabel, describeValue } from "@/modules/audit/labels";
import { writeAudit } from "@/modules/audit/audit";
import { prisma } from "@/lib/db";
import { formatDateTime } from "@/lib/format";

// Nhật ký thao tác: lọc theo người, thời gian, loại; xuất file Excel (0.4.3).
export const GET = api({ permission: P.SYSTEM }, async ({ req, user, actor }) => {
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const exportXlsx = sp.export === "xlsx";
  const filter = auditFilterSchema.parse({ ...sp, limit: exportXlsx ? 5000 : sp.limit });
  const result = await queryAudit(user.branchId, filter);
  if (!exportXlsx) return result;

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Nhật ký thao tác");
  ws.columns = [
    { header: "Thời gian", key: "at", width: 18 },
    { header: "Người", key: "user", width: 16 },
    { header: "Thiết bị", key: "device", width: 16 },
    { header: "Thao tác", key: "action", width: 26 },
    { header: "Đối tượng", key: "entity", width: 34 },
    { header: "Trước", key: "before", width: 30 },
    { header: "Sau", key: "after", width: 30 },
    { header: "Lý do, người duyệt", key: "reason", width: 30 },
    { header: "Nhạy cảm", key: "sensitive", width: 10 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const r of result.rows) {
    ws.addRow({
      at: formatDateTime(r.createdAt),
      user: r.userName ?? "",
      device: r.deviceName ?? "",
      action: actionLabel(r.action),
      entity: r.entityLabel ?? r.entityId ?? "",
      before: describeValue(r.before),
      after: describeValue(r.after),
      reason: [r.reason, r.approvedByName ? `${r.approvedByName} duyệt` : null]
        .filter(Boolean)
        .join(" · "),
      sensitive: r.sensitive ? "Có" : "",
    });
  }
  await writeAudit(prisma, actor, {
    action: "data.export",
    entityType: "audit_logs",
    entityLabel: `Nhật ký thao tác (${result.rows.length} dòng)`,
  });
  const buf = await wb.xlsx.writeBuffer();
  return new Response(new Uint8Array(buf as ArrayBuffer), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="nhat-ky-thao-tac.xlsx"`,
    },
  });
});
