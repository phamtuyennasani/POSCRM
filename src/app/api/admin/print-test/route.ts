import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { prisma } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { queuePrint } from "@/modules/printing/print-service";
import { browserSlip } from "@/modules/printing/receipt-printer";
import { sampleReceipt } from "@/modules/printing/samples";
import { getSettings } from "@/modules/settings/settings";
import { writeAudit } from "@/modules/audit/audit";
import { newId } from "@/lib/id";

// Trang "In thử" (0.9.4): in hóa đơn mẫu ra một máy in qua hàng đợi; không chọn máy in thì trả
// phiếu mẫu về để in bằng hộp thoại của trình duyệt.
export const POST = api({ permission: P.MENU }, async ({ req, user, actor }) => {
  const { printerId, openDrawer } = await readJson(
    req,
    z.object({ printerId: z.string().length(26).nullable(), openDrawer: z.boolean().optional() }),
  );
  const s = await getSettings(user.branchId);
  const sample = sampleReceipt({
    name: s["store.name"],
    address: s["store.address"],
    phone: s["store.phone"],
  });
  if (!printerId) {
    const slip = await browserSlip({ ...sample, title: "In thử" }, s["receipt.browserPaper"]);
    await writeAudit(prisma, actor, {
      action: "print.test",
      entityType: "printer",
      entityLabel: "Hộp thoại in của trình duyệt",
    });
    return { slip };
  }
  const printer = await prisma.printer.findFirst({
    where: { id: printerId, branchId: user.branchId, deletedAt: null },
  });
  if (!printer) throw notFound("Không tìm thấy máy in");
  const job = await queuePrint({
    branchId: user.branchId,
    printerId,
    doc: { ...sample, title: `In thử · ${printer.name}` },
    openDrawer: !!openDrawer,
    dedupeKey: `print:test:${newId()}`,
  });
  await writeAudit(prisma, actor, {
    action: "print.test",
    entityType: "printer",
    entityId: printer.id,
    entityLabel: printer.name,
  });
  // In thử có mở két cũng là mở két không có giao dịch (2.10.3)
  if (openDrawer)
    await writeAudit(prisma, actor, {
      action: "cash.drawer_open",
      entityType: "printer",
      entityId: printer.id,
      entityLabel: printer.name,
      reason: "In thử máy in",
    });
  return { jobId: job.id, slip: null };
});
