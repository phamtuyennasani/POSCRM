import "server-only";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { transaction, type Tx } from "@/lib/db";
import { Prisma, type Order, type OrderItem } from "@/generated/prisma/client";
import { badRequest, conflict, notFound, ruleViolation } from "@/lib/errors";
import { localParts, businessDay } from "@/lib/business-day";
import { getSettings } from "@/modules/settings/settings";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { priceOrder, type PriceInput } from "@/modules/orders/pricing";
import {
  choiceSchema,
  promoSchema,
  ruleSchema,
  calculate,
  timing,
  type Benefits,
  type Campaign,
} from "./discounts";
import { id, member } from "./profiles";

const code = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[0-9A-Z_-]{1,64}$/, "Mã chỉ gồm chữ không dấu, số, gạch ngang, gạch dưới");
export const codesSchema = z.object({
  manual: z.array(code).max(5000).default([]),
  pattern: code.default("KM-XXXXXX"),
  count: z.number().int().min(0).max(5000).default(0),
});
export const campaignSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("promo"), data: promoSchema, codes: codesSchema.optional() }),
  z.object({ action: z.literal("codes"), id, codes: codesSchema }),
  z.object({ action: z.literal("toggle"), id, active: z.boolean() }),
  z.object({ action: z.literal("toggleCode"), id, active: z.boolean() }),
]);
async function addCodes(
  tx: Tx,
  branchId: string,
  promotionId: string,
  c: z.infer<typeof codesSchema>,
) {
  const set = new Set(c.manual);
  if (set.size !== c.manual.length) throw badRequest("Danh sách có mã trùng");
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  if (
    c.count &&
    (!c.pattern.includes("X") || letters.length ** (c.pattern.split("X").length - 1) < c.count)
  )
    throw badRequest("Cần thêm ký tự X để tạo đủ mã");
  const n = c.count + set.size;
  const taken = await tx.promotionCode.findMany({ where: { branchId }, select: { code: true } });
  const used = new Set(taken.map((i) => i.code));
  if (c.manual.some((v) => used.has(v))) throw conflict("Mã đã được phát hành");
  for (let i = 0; set.size < n && i < Math.max(100, n * 20); i++) {
    const v = c.pattern.replaceAll("X", () => letters[randomInt(letters.length)]);
    if (!used.has(v)) set.add(v);
  }
  if (set.size !== n || !n) throw badRequest("Hãy nhập mã hoặc đổi cú pháp để tạo đủ mã mới");
  await tx.promotionCode.createMany({
    data: [...set].map((code) => ({ code, branchId, promotionId })),
  });
}
export async function managePromo(actor: AuditActor, cmd: z.infer<typeof campaignSchema>) {
  const { branchId } = actor;
  return transaction(async (tx) => {
    let promoId = "";
    if (cmd.action === "promo") {
      const { rule, ...data } = cmd.data;
      const ids = [...new Set([...rule.products, ...rule.gifts])];
      if (
        ids.length !==
          (await tx.product.count({ where: { id: { in: ids }, branchId, deletedAt: null } })) ||
        rule.categories.length !==
          (await tx.category.count({
            where: { branchId, id: { in: rule.categories }, deletedAt: null },
          }))
      )
        throw badRequest("Kiểm tra lại món và nhóm món");
      if (
        (rule.groupId &&
          !(await tx.customerGroup.findFirst({ where: { branchId, id: rule.groupId } }))) ||
        (rule.tierId &&
          !(await tx.customerTier.findFirst({ where: { branchId, id: rule.tierId } })))
      )
        throw badRequest("Sai nhóm hoặc hạng");
      const p = await tx.promotion.create({
        data: { branchId, ...data, rule: { create: { branchId, config: rule } } },
      });
      promoId = p.id;
      if (cmd.codes && (cmd.codes.manual.length || cmd.codes.count)) {
        if (!data.coded) throw badRequest("Chọn dùng mã trước khi phát hành");
        await addCodes(tx, branchId, p.id, cmd.codes);
      }
    } else if (cmd.action === "toggleCode") {
      if (
        !(
          await tx.promotionCode.updateMany({
            where: { branchId, id: cmd.id, usage: null },
            data: { active: cmd.active },
          })
        ).count
      )
        throw ruleViolation("Mã không tồn tại hoặc đã dùng");
      promoId = cmd.id;
    } else {
      const p = await tx.promotion.findFirst({ where: { id: cmd.id, branchId } });
      if (!p) throw notFound("Không có khuyến mại");
      promoId = p.id;
      if (cmd.action === "codes") {
        if (!p.coded) throw badRequest("Chương trình không dùng mã");
        await addCodes(tx, branchId, p.id, cmd.codes);
      } else await tx.promotion.update({ where: { id: p.id }, data: { active: cmd.active } });
    }
    await writeAudit(tx, actor, {
      action: "promotion." + cmd.action,
      entityType: "promotion",
      entityId: promoId,
      after:
        cmd.action === "promo"
          ? cmd.data
          : cmd.action === "codes"
            ? { count: cmd.codes.count + cmd.codes.manual.length }
            : { active: cmd.active },
    });
    return { id: promoId };
  });
}
export async function crmPrice(
  tx: Tx,
  order: Order,
  rows: OrderItem[],
  input: PriceInput,
  verifyCode = false,
) {
  const { branchId, customerId } = order;
  const choice = choiceSchema.parse(order.promotionChoice ?? {});
  const programs = await tx.promotion.findMany({
    where: { branchId, active: true },
    include: { rule: true },
    orderBy: { createdAt: "asc" },
  });
  const customer = customerId ? await member(tx, branchId, customerId) : null;
  if (!programs.length && !customer?.tier?.discountBp && !choice.code) {
    const base = priceOrder(input);
    return { price: base, base, benefits: null };
  }
  let codes = choice.code
    ? await tx.promotionCode.findUnique({
        where: { branchId_code: { branchId, code: choice.code } },
        include: { usage: true },
      })
    : null;
  const invalid = !codes?.active || !programs.some((p) => p.id === codes?.promotionId);
  const taken = codes?.usage && codes.usage.orderId !== order.id;
  if (choice.code && (invalid || taken)) {
    if (verifyCode)
      throw ruleViolation(taken ? "Mã đã sử dụng" : "Mã không tồn tại hoặc đang khóa");
    // Mã đã khóa không được làm kẹt thao tác sửa, hủy hoặc tách đơn.
    codes = null;
  }
  const usage = await tx.promotionUsage.groupBy({
    by: ["promotionId", "customerId"],
    where: { branchId, orderId: { not: order.id }, promotionId: { in: programs.map((p) => p.id) } },
    _sum: { amount: true },
    _count: true,
  });
  const promos: Campaign[] = programs.map((p) => {
    const counts = usage.filter((u) => u.promotionId === p.id);
    return {
      ...p,
      rule: ruleSchema.parse(p.rule?.config),
      spent: counts.reduce((s, r) => s + (r._sum.amount ?? 0), 0),
      used: counts.find((r) => r.customerId === customerId)?._count ?? 0,
      codeId: codes?.promotionId === p.id ? codes.id : undefined,
    };
  });
  const prods = await tx.product.findMany({
    where: { branchId, id: { in: rows.flatMap((r) => r.productId ?? []) } },
    select: { id: true, categoryId: true },
  });
  const now = new Date(),
    zone = (await getSettings(branchId))["day.timezone"],
    parts = localParts(now, zone);
  const ctx = {
    customer,
    channel: order.type,
    day: businessDay(now, "00:00", zone),
    minutes: parts.hour * 60 + parts.minute,
    items: rows.map((i) => ({
      id: i.id,
      productId: i.parentId ? null : i.productId,
      categoryId: prods.find((p) => p.id === i.productId)?.categoryId ?? null,
    })),
  };
  return calculate(input, ctx, promos, choice);
}

// Chỉ giữ ngân sách và mã khi bắt đầu thu. Lần thu sau của cùng đơn dùng lại phần đã giữ.
export async function reserveBenefits(tx: Tx, order: Order) {
  const saved = order.benefits as unknown as Benefits | null;
  if (!saved?.applied.length) return;
  const { branchId, customerId } = order;
  const ids = saved.applied.map((x) => x.id).sort();
  await tx.$queryRaw`SELECT id FROM promotions WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
  const zone = (await getSettings(branchId))["day.timezone"],
    now = new Date(),
    parts = localParts(now, zone);
  for (const row of saved.applied) {
    const promotionId = row.id;
    const prior = await tx.promotionUsage.findUnique({
      where: { orderId_promotionId: { orderId: order.id, promotionId } },
    });
    if (prior) {
      if (prior.amount !== row.amount || prior.codeId !== row.codeId)
        throw conflict("Khuyến mại thay đổi sau khi thu một phần. Hủy khoản đã thu trước.");
      continue;
    }
    const p = await tx.promotion.findFirstOrThrow({
      where: { branchId, id: promotionId },
      include: { rule: true },
    });
    const r = ruleSchema.parse(p.rule?.config);
    if (
      !p.active ||
      timing(r, businessDay(now, "00:00", zone), parts.hour * 60 + parts.minute) !== "Đang chạy"
    )
      throw conflict("Khuyến mại đã hết hiệu lực. Cập nhật lại ưu đãi.");
    if (
      p.budget &&
      ((await tx.promotionUsage.aggregate({ where: { promotionId }, _sum: { amount: true } }))._sum
        .amount ?? 0) +
        row.amount >
        p.budget
    )
      throw conflict("Đã hết ngân sách. Cập nhật lại ưu đãi.");
    if (
      p.perCustomer &&
      (!customerId ||
        (await tx.promotionUsage.count({ where: { promotionId, customerId } })) >= p.perCustomer)
    )
      throw conflict("Khách đã dùng hết lượt");
    if (row.codeId) {
      const codeId = row.codeId;
      await tx.$queryRaw`SELECT id FROM promotion_codes WHERE id=${codeId} FOR UPDATE`;
      if (
        !(await tx.promotionCode.findFirst({
          where: { id: codeId, active: true, branchId, promotionId, usage: null },
        }))
      )
        throw conflict("Mã đã dùng hoặc bị khóa");
    }
    await tx.promotionUsage.create({
      data: {
        branchId,
        promotionId,
        customerId,
        orderId: order.id,
        amount: row.amount,
        codeId: row.codeId,
      },
    });
  }
}
