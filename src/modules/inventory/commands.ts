import "server-only";
import { type Tx } from "@/lib/db";
import { newId } from "@/lib/id";
import { badRequest, forbidden, notFound, ruleViolation } from "@/lib/errors";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { runIdempotent } from "@/modules/system/idempotency";
import {
  account,
  salaryVoucher,
  checkPeriod,
  currentDay,
  distinct,
  entry,
  header,
  lockBooks,
  material,
  type Header,
} from "./ledger";
import { createPurchase, finishPurchase, returnPurchase, payDebt } from "./purchases";
import { createCount, finishCount, issue, produce } from "./operations";
import { flushSales } from "./sales";
import type { Command, Op } from "./schemas";

export type Access = { finance: boolean; admin: boolean; export?: boolean };
async function recipes(tx: Tx, branchId: string, d: Op<"recipes">) {
  distinct(d.recipes.map((r) => r.target + r.targetId));
  const ingredients = await tx.ingredient.findMany({ where: { branchId } });
  const ingredientsById = new Map(ingredients.map((i) => [i.id, i]));
  for (const { target, targetId, lines } of d.recipes) {
    const match = { id: targetId, deletedAt: null };
    const valid =
      target === "SEMI"
        ? ingredientsById.get(targetId)?.kind === "SEMI"
        : target === "PRODUCT"
          ? await tx.product.count({ where: { ...match, branchId } })
          : target === "VARIANT"
            ? await tx.productVariant.count({
                where: { ...match, product: { branchId, deletedAt: null } },
              })
            : await tx.modifier.count({
                where: { ...match, group: { branchId, deletedAt: null } },
              });
    if (!valid) throw notFound("Không tìm thấy món, cỡ, topping hoặc bán thành phẩm");
    distinct(lines.map((l) => l.ingredientId));
    for (const line of lines) {
      const i = ingredientsById.get(line.ingredientId);
      if (!i) throw notFound("Nguyên liệu không thuộc chi nhánh");
      if (target === "SEMI" && i.kind !== "RAW")
        throw badRequest("Bán thành phẩm chỉ được làm từ nguyên liệu thô");
    }
    const where = { branchId, target, targetId };
    await tx.recipe.deleteMany({ where });
    if (lines.length) await tx.recipe.createMany({ data: lines.map((l) => ({ ...where, ...l })) });
  }
  return d.recipes[0].targetId;
}
async function apply(tx: Tx, h: Header, cmd: Command): Promise<string> {
  const { branchId } = h;
  switch (cmd.op) {
    case "policy":
      return (
        await tx.stockPolicy.update({
          where: { branchId },
          data: { enabled: cmd.enabled, allowNegative: cmd.allowNegative },
        })
      ).id;
    case "import": {
      distinct(cmd.rows.map((i) => i.code));
      let id = "";
      for (const row of cmd.rows) id = await apply(tx, h, row);
      return id;
    }
    case "ingredient": {
      const {
        id,
        conversions,
        code,
        name,
        groupName,
        kind,
        unit,
        minMilli,
        maxMilli,
        costMode,
        unitCost,
      } = cmd;
      const fields = { code, name, groupName, kind, unit, minMilli, maxMilli, costMode, unitCost };
      if (fields.maxMilli && fields.maxMilli < fields.minMilli)
        throw badRequest("Tồn tối đa phải từ mức tối thiểu trở lên");
      distinct([fields.unit, ...conversions.map((c) => c.unit)].map((u) => u.toLowerCase()));
      if (id) {
        const i = await material(tx, branchId, id);
        if (i.kind !== fields.kind || i.unit !== fields.unit || i.costMode !== fields.costMode)
          throw ruleViolation("Không đổi loại, đơn vị cơ sở hoặc cách tính giá vốn sau khi tạo");
        await tx.unitConversion.deleteMany({ where: { ingredientId: id } });
        return (
          await tx.ingredient.update({
            where: { id },
            data: { ...fields, conversions: { create: conversions } },
          })
        ).id;
      }
      return (
        await tx.ingredient.create({
          data: { ...fields, branchId, conversions: { create: conversions } },
        })
      ).id;
    }
    case "recipes":
      return recipes(tx, branchId, cmd);
    case "supplier": {
      const { id, code, name, phone, address, openingDebt } = cmd;
      const fields = { code, name, phone, address, openingDebt };
      if (!id) return (await tx.supplier.create({ data: { branchId, ...fields } })).id;
      const s = await tx.supplier.findFirst({ where: { id, branchId } });
      if (!s) throw notFound("Không tìm thấy nhà cung cấp");
      if (s.openingDebt !== fields.openingDebt)
        throw ruleViolation("Không được thay đổi dư nợ đầu kỳ");
      return (await tx.supplier.update({ where: { id }, data: fields })).id;
    }
    case "purchase":
      return createPurchase(tx, h, cmd);
    case "finish":
      return cmd.kind === "purchase" ? finishPurchase(tx, h, cmd.id) : finishCount(tx, h, cmd.id);
    case "return":
      return returnPurchase(tx, h, cmd);
    case "pay":
      return payDebt(tx, h, cmd);
    case "count":
      return createCount(tx, h, cmd);
    case "issue":
      return issue(tx, h, cmd);
    case "produce":
      return produce(tx, h, cmd);
    case "account": {
      if (cmd.auto)
        await tx.cashAccount.updateMany({
          where: { branchId, autoKind: cmd.kind },
          data: { autoKind: null },
        });
      const a = await tx.cashAccount.create({
        data: { branchId, name: cmd.name, kind: cmd.kind, autoKind: cmd.auto ? cmd.kind : null },
      });
      await entry(tx, h, a.id, cmd.opening, "OPEN", a.id, "Số dư đầu kỳ");
      return a.id;
    }
    case "defaultAccount": {
      const a = await account(tx, branchId, cmd.accountId);
      await tx.cashAccount.updateMany({
        where: { branchId, autoKind: a.kind },
        data: { autoKind: null },
      });
      await tx.cashAccount.update({ where: { id: a.id }, data: { autoKind: a.kind } });
      return a.id;
    }
    case "cash":
      if (cmd.kind === "SALARY")
        return salaryVoucher(
          tx,
          h,
          newId(),
          cmd.amount,
          { accountId: cmd.accountId },
          cmd.category,
          cmd.note,
        );
      return (
        await entry(
          tx,
          h,
          cmd.accountId,
          cmd.kind === "IN" ? cmd.amount : -cmd.amount,
          cmd.kind,
          newId(),
          cmd.category,
          { note: cmd.note, includeInProfit: cmd.includeInProfit },
        )
      ).id;
    case "transfer": {
      if (cmd.fromId === cmd.toId) throw badRequest("Chọn hai quỹ khác nhau");
      const t = await tx.cashTransfer.create({
        data: { ...h, fromId: cmd.fromId, toId: cmd.toId, amount: cmd.amount },
      });
      await entry(tx, h, t.fromId, -t.amount, "TRANSFER", t.id, "Chuyển quỹ đi");
      await entry(tx, h, t.toId, t.amount, "TRANSFER", t.id, "Nhận chuyển quỹ");
      return t.id;
    }
    case "lock":
      return (await tx.periodLock.create({ data: { ...h, businessDay: cmd.through } })).id;
  }
}
export async function execute(a: AuditActor, d: Command, key: string, access: Access) {
  if (
    !access.finance &&
    (["cash", "account", "defaultAccount", "pay", "transfer", "lock"].includes(d.op) ||
      (d.op === "purchase" && d.paid > 0) ||
      (d.op === "finish" && d.kind === "purchase"))
  )
    throw forbidden();
  if (!access.admin && (d.op === "policy" || d.op === "lock")) throw forbidden();
  const { branchId } = a;
  return runIdempotent(key, a, "inventory." + d.op, d, async (tx) => {
    await lockBooks(tx, branchId, true);
    const now = await currentDay(branchId);
    let date = ("day" in d && d.day) || now;
    if (d.op === "finish" || ("replaceId" in d && d.replaceId)) {
      const id = d.op === "finish" ? d.id : d.replaceId!;
      const where = { branchId, id, draft: true };
      const purchase = d.op === "finish" ? d.kind === "purchase" : d.op === "purchase";
      const doc = purchase
        ? await tx.purchaseOrder.findFirst({ where })
        : await tx.stockCount.findFirst({ where });
      if (!doc) throw ruleViolation("Phiếu không còn ở trạng thái tạm");
      if ("paid" in doc && doc.paid && !access.finance) throw forbidden();
      if (d.op === "finish") date = doc.businessDay;
      if (doc.businessDay < now && !access.admin)
        throw forbidden("Không có quyền sửa chứng từ ngày trước");
    }
    if (date > now) throw badRequest("Không ghi chứng từ tương lai");
    if (date < now && !access.admin)
      throw forbidden("Chỉ người có quyền hệ thống mới được ghi lùi ngày");
    const h = header(a, date);
    if (d.op === "lock") {
      if (d.through >= now) throw badRequest("Chỉ khóa các ngày bán hàng đã kết thúc");
      await checkPeriod(tx, { ...h, businessDay: d.through });
    } else await checkPeriod(tx, h);
    await flushSales(tx, branchId);
    const id = await apply(tx, h, d);
    await writeAudit(tx, a, {
      action: "inventory." + d.op,
      entityType: d.op,
      entityId: id,
      after: d,
      sensitive: true,
    });
    return { id };
  });
}
