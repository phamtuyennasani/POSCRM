import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { prisma } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { queuePrint } from "@/modules/printing/print-service";
import { sampleReceipt } from "@/modules/printing/samples";
import { getSettings } from "@/modules/settings/settings";
import { writeAudit } from "@/modules/audit/audit";
import { newId } from "@/lib/id";

// Trang "In thử" (0.9.4): in hóa đơn mẫu ra một máy in qua hàng đợi.
export const POST = api({ permission: P.MENU }, async ({ req, user, actor }) => {
  const { printerId, openDrawer } = await readJson(
    req,
    z.object({ printerId: z.string().length(26), openDrawer: z.boolean().optional() }),
  );
  const printer = await prisma.printer.findFirst({
    where: { id: printerId, branchId: user.branchId, deletedAt: null },
  });
  if (!printer) throw notFound("Không tìm thấy máy in");
  const s = await getSettings(user.branchId);
  const job = await queuePrint({
    branchId: user.branchId,
    printerId,
    doc: {
      ...sampleReceipt({
        name: s["store.name"],
        address: s["store.address"],
        phone: s["store.phone"],
      }),
      title: `In thử · ${printer.name}`,
    },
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
  return { jobId: job.id };
});
