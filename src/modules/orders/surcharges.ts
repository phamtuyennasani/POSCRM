import "server-only";
import { z } from "zod";
import { prisma, transaction, type Tx } from "@/lib/db";
import { badRequest, notFound } from "@/lib/errors";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { TAX_RATE_CODES, TAX_RATE_LABELS } from "@/modules/menu/labels";
import { getSettings } from "@/modules/settings/settings";
import { resolveTaxRate } from "./pricing";
import { adjustmentText } from "./adjustment-text";

// Thu khác (1B.2.4, KE-HOACH 5.3 bước 3): quán khai báo nhiều khoản, mỗi khoản có cách tính và
// thuế suất riêng; khoản tự áp dụng chọn theo loại đơn và khu vực bàn. Đơn chụp lại khoản lúc áp.

// Đơn từ app không tự áp khoản nào nên không có trong danh sách (quyết định 79, 85).
const ORDER_TYPES = ["DINE_IN", "TAKEAWAY"] as const;
const ORDER_TYPE_LABEL = { DINE_IN: "Tại bàn", TAKEAWAY: "Mang về" } as const;

export const surchargeSchema = z
  .object({
    name: z.string().trim().min(1, "Chưa nhập tên khoản").max(100),
    type: z.enum(["PERCENT", "AMOUNT"]),
    value: z.number().int().min(1, "Giá trị phải lớn hơn 0"),
    taxRate: z.enum(TAX_RATE_CODES).default("DEFAULT"),
    autoApply: z.boolean().default(false),
    orderTypes: z.array(z.enum(ORDER_TYPES)).default(["DINE_IN"]),
    areaIds: z.array(z.string().length(26)).max(50).default([]),
    active: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    if (v.type === "PERCENT" && v.value > 10000)
      ctx.addIssue({ code: "custom", path: ["value"], message: "Tối đa 100%" });
    if (v.autoApply && v.orderTypes.length === 0)
      ctx.addIssue({ code: "custom", path: ["orderTypes"], message: "Chọn ít nhất một loại đơn" });
  });

export { adjustmentText };

export async function listSurcharges(branchId: string, onlyActive = false) {
  const rows = await prisma.surcharge.findMany({
    where: { branchId, deletedAt: null, ...(onlyActive ? { active: true } : {}) },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    type: r.type,
    value: r.value,
    taxRate: r.taxRate,
    autoApply: r.autoApply,
    orderTypes: r.orderTypes as string[],
    areaIds: r.areaIds as string[],
    active: r.active,
  }));
}

function auditView(
  r: z.infer<typeof surchargeSchema> | null,
  areaName: (id: string) => string,
): Record<string, unknown> | null {
  if (!r) return null;
  return {
    ten: r.name,
    cach_tinh: adjustmentText(r.type, r.value),
    thue: TAX_RATE_LABELS[r.taxRate],
    tu_ap_dung: r.autoApply
      ? `${r.orderTypes.map((t) => ORDER_TYPE_LABEL[t]).join(", ")}${
          r.areaIds.length ? ` · ${r.areaIds.map(areaName).join(", ")}` : ""
        }`
      : "Không",
    dang_dung: r.active,
  };
}

export async function saveSurcharge(
  actor: AuditActor,
  id: string | null,
  raw: z.input<typeof surchargeSchema>,
) {
  const input = surchargeSchema.parse(raw);
  return transaction(async (tx) => {
    const before = id
      ? await tx.surcharge.findFirst({ where: { id, branchId: actor.branchId, deletedAt: null } })
      : null;
    if (id && !before) throw notFound("Không tìm thấy khoản thu");
    const areas = await tx.area.findMany({ where: { branchId: actor.branchId } });
    if (input.areaIds.some((a) => !areas.some((x) => x.id === a)))
      throw badRequest("Có khu vực không còn");
    const sortOrder =
      before?.sortOrder ??
      ((
        await tx.surcharge.aggregate({
          where: { branchId: actor.branchId },
          _max: { sortOrder: true },
        })
      )._max.sortOrder ?? 0) + 1;
    const row = before
      ? await tx.surcharge.update({ where: { id: before.id }, data: input })
      : await tx.surcharge.create({ data: { ...input, branchId: actor.branchId, sortOrder } });
    const areaName = (a: string) => areas.find((x) => x.id === a)?.name ?? a;
    await writeAudit(tx, actor, {
      action: "surcharge.save",
      entityType: "surcharge",
      entityId: row.id,
      entityLabel: row.name,
      before: before
        ? auditView(
            surchargeSchema.parse({
              ...before,
              orderTypes: before.orderTypes,
              areaIds: before.areaIds,
            }),
            areaName,
          )
        : null,
      after: auditView(input, areaName),
    });
    return { id: row.id };
  });
}

/** Xóa khoản thu: các đơn đã áp vẫn giữ bản chụp. */
export async function deleteSurcharge(actor: AuditActor, id: string) {
  return transaction(async (tx) => {
    const row = await tx.surcharge.findFirst({
      where: { id, branchId: actor.branchId, deletedAt: null },
    });
    if (!row) throw notFound("Không tìm thấy khoản thu");
    await tx.surcharge.update({ where: { id }, data: { deletedAt: new Date(), active: false } });
    await writeAudit(tx, actor, {
      action: "surcharge.delete",
      entityType: "surcharge",
      entityId: id,
      entityLabel: row.name,
      before: { ten: row.name, cach_tinh: adjustmentText(row.type, row.value) },
    });
    return { ok: true };
  });
}

/** Chụp một khoản thu vào đơn: tên, cách tính, thuế suất theo ngày bán hàng của đơn. */
async function snapshot(
  tx: Tx,
  branchId: string,
  def: { name: string; type: "PERCENT" | "AMOUNT"; value: number; taxRate: string },
  businessDay: string,
) {
  const s = await getSettings(branchId, tx);
  return {
    name: def.name,
    type: def.type,
    value: def.value,
    taxRateBp: resolveTaxRate(
      { taxRate: def.taxRate, alcoholTobacco: false },
      {
        rateBp: s["tax.defaultRate"],
        rateAfterBp: s["tax.rateAfter"],
        switchDay: s["tax.switchDay"],
      },
      businessDay,
    ),
  };
}

/**
 * Áp lại các khoản tự áp dụng theo loại đơn và khu vực bàn hiện tại (mở đơn, đổi loại, đổi bàn, tách).
 * Khoản thu ngân đã tắt trên đơn thì giữ tắt; khoản không còn hợp thì gỡ. Trả về true nếu có đổi.
 * Đơn từ app không tự áp khoản nào: tổng đơn phải khớp số tiền trên app (2.7.1).
 */
export async function syncAutoSurcharges(tx: Tx, orderId: string): Promise<boolean> {
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    include: {
      tables: { where: { releasedAt: null }, include: { table: true } },
      surcharges: true,
    },
  });
  const defs = await tx.surcharge.findMany({
    where: { branchId: order.branchId, deletedAt: null, active: true, autoApply: true },
  });
  const areaIds = new Set(order.tables.map((t) => t.table.areaId));
  let changed = false;
  for (const d of defs) {
    const types = d.orderTypes as string[];
    const areas = d.areaIds as string[];
    const fits =
      !order.appOrderCode &&
      types.includes(order.type) &&
      (areas.length === 0 || areas.some((a) => areaIds.has(a)));
    const row = order.surcharges.find((r) => r.surchargeId === d.id);
    if (fits && !row) {
      await tx.orderSurcharge.create({
        data: {
          orderId,
          surchargeId: d.id,
          auto: true,
          ...(await snapshot(tx, order.branchId, d, order.businessDay)),
        },
      });
      changed = true;
    } else if (!fits && row && row.auto && row.active) {
      await tx.orderSurcharge.delete({ where: { id: row.id } });
      changed = true;
    }
  }
  return changed;
}

export const orderSurchargeSchema = z.object({
  surchargeId: z.string().length(26),
  active: z.boolean(),
});

/** Thu ngân bật tắt một khoản thu trên đơn (màn "Giảm giá, thu khác"). */
export async function toggleOrderSurcharge(
  tx: Tx,
  actor: AuditActor,
  order: { id: string; code: string; businessDay: string },
  input: z.infer<typeof orderSurchargeSchema>,
) {
  const row = await tx.orderSurcharge.findUnique({
    where: { orderId_surchargeId: { orderId: order.id, surchargeId: input.surchargeId } },
  });
  let name: string;
  if (row) {
    if (row.active === input.active) return false;
    await tx.orderSurcharge.update({ where: { id: row.id }, data: { active: input.active } });
    name = row.name;
  } else {
    if (!input.active) return false;
    const def = await tx.surcharge.findFirst({
      where: { id: input.surchargeId, branchId: actor.branchId, deletedAt: null, active: true },
    });
    if (!def) throw badRequest("Khoản thu không còn dùng");
    await tx.orderSurcharge.create({
      data: {
        orderId: order.id,
        surchargeId: def.id,
        auto: false,
        createdBy: actor.userId,
        ...(await snapshot(tx, actor.branchId, def, order.businessDay)),
      },
    });
    name = def.name;
  }
  await writeAudit(tx, actor, {
    action: "order.surcharge",
    entityType: "order",
    entityId: order.id,
    entityLabel: `Đơn ${order.code}`,
    before: { thu_khac: `${name}: ${input.active ? "tắt" : "bật"}` },
    after: { thu_khac: `${name}: ${input.active ? "bật" : "tắt"}` },
  });
  return true;
}
