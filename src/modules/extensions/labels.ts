import "server-only";
import { prisma } from "@/lib/db";
import { z } from "zod";
import { badRequest } from "@/lib/errors";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { runIdempotent } from "@/modules/system/idempotency";
import { decodeLabel, layoutSchema, sample } from "./barcode";
import {
  insertItems,
  lockOrder,
  newItemSchema,
  recalcOrder,
  notify,
} from "@/modules/orders/orders";
import { checkOrderStock } from "@/modules/inventory/sales";
const paper = z.object({ width: z.int().min(38).max(120), height: z.int().min(30).max(150) });
export const formatInput = z.object({ layout: layoutSchema, paper, active: z.boolean() });
export async function setFormat(a: AuditActor, d: z.infer<typeof formatInput>, key: string | null) {
  const { branchId } = a;
  return runIdempotent(key, a, "barcode.save", d, async (tx) => {
    const { prefix } = d.layout;
    const fields = { layout: d.layout, active: d.active };
    const others = await tx.barcodeFormat.findMany({
      where: { branchId, active: true, NOT: { prefix } },
    });
    if (d.active && others.some((o) => o.prefix.startsWith(prefix) || prefix.startsWith(o.prefix)))
      throw badRequest("Tiền tố trùng với một mẫu đang dùng");
    await tx.barcodeFormat.upsert({
      where: { branchId_prefix: { branchId, prefix } },
      create: { branchId, prefix, ...fields },
      update: fields,
    });
    await tx.labelTemplate.upsert({
      where: { branchId },
      create: { branchId, layout: d.paper },
      update: { layout: d.paper },
    });
    await writeAudit(tx, a, {
      action: "barcode.save",
      entityType: "branch",
      entityId: branchId,
      after: d,
    });
    return { prefix };
  });
}
export async function labelDesk(branchId: string) {
  const [forms, stock, template] = await Promise.all([
    prisma.barcodeFormat.findMany({ where: { branchId } }),
    prisma.product.findMany({
      where: { branchId, kind: "NORMAL", active: true, deletedAt: null },
      select: { id: true, code: true, name: true, barcode: true, byWeight: true, price: true },
      orderBy: { name: "asc" },
    }),
    prisma.labelTemplate.findUnique({ where: { branchId } }),
  ]);
  return {
    formats: forms.map((f) => ({ layout: layoutSchema.parse(f.layout), active: f.active })),
    stock,
    paper: template ? paper.parse(template.layout) : { width: 50, height: 40 },
    sample,
  };
}
export const scanInput = z.object({
  orderId: z.string().length(26),
  version: z.int(),
  barcode: z.string().regex(/^\d{13}$/),
});
export async function scan(a: AuditActor, d: z.infer<typeof scanInput>, key: string | null) {
  const { branchId } = a,
    { orderId, barcode } = d;
  const result = await runIdempotent(key, a, "barcode.scan", d, async (tx) => {
    const order = await lockOrder(tx, branchId, orderId, d.version);
    const formats = await tx.barcodeFormat.findMany({ where: { branchId, active: true } });
    const matches = formats.filter((f) => barcode.startsWith(f.prefix));
    const data =
      matches.length === 1 ? decodeLabel(layoutSchema.parse(matches[0].layout), barcode) : null;
    if (!data) throw badRequest("Tem cân sai cấu trúc hoặc số kiểm tra");
    const codes = [data.product, data.product.replace(/^0+(?=\d)/, "")];
    const products = await tx.product.findMany({
      where: {
        branchId,
        deletedAt: null,
        active: true,
        kind: "NORMAL",
        byWeight: true,
        unit: "kg",
        OR: [
          { barcode: { in: codes } },
          { barcode: null, code: { in: codes } },
          { barcode: "", code: { in: codes } },
        ],
      },
    });
    if (products.length !== 1) throw badRequest("Không xác định được duy nhất một món bán theo kg");
    const item = newItemSchema.parse({ productId: products[0].id, quantity: data.grams / 1000 });
    const ids = await insertItems(tx, a, orderId, order.businessDay, [item], { weighed: true });
    await recalcOrder(tx, orderId);
    await checkOrderStock(tx, branchId, orderId);
    await writeAudit(tx, a, {
      action: "barcode.scan",
      entityType: "order",
      entityId: orderId,
      after: { barcode, grams: data.grams, itemId: ids[0] },
    });
    return { version: order.version, grams: data.grams };
  });
  notify(branchId, orderId, result.version);
  return result;
}
