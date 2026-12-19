import "server-only";
import { badRequest, ruleViolation } from "@/lib/errors";
import type { Tx } from "@/lib/db";
import { formatDocCode, nextSequence } from "@/modules/sequences/sequences";
import {
  balance,
  checkPeriod,
  distinct,
  material,
  move,
  scale,
  valuation,
  type Header,
} from "./ledger";
import type { Op } from "./schemas";

export async function createCount(tx: Tx, h: Header, d: Op<"count">) {
  distinct(d.lines.map((i) => i.ingredientId));
  const items = [];
  for (const l of d.lines) {
    const i = await material(tx, h.branchId, l.ingredientId);
    const b = await balance(tx, i, h.businessDay);
    if (l.expected !== undefined && l.expected !== b.qty)
      throw ruleViolation(
        "Tồn kho " + i.name + " vừa thay đổi. Tải lại và đếm lại trước khi cân bằng.",
      );
    items.push({ ...l, expected: b.qty, varianceValue: valuation(i, b, l.actual - b.qty) });
  }
  const data = { ...h, draft: true, items: { create: items } };
  let row;
  if (d.replaceId) {
    const prev = await tx.stockCount.findFirst({
      where: { branchId: h.branchId, id: d.replaceId, draft: true },
    });
    if (!prev) throw ruleViolation("Phiếu kiểm không còn ở trạng thái tạm");
    await checkPeriod(tx, { ...h, businessDay: prev.businessDay });
    await tx.stockCountItem.deleteMany({ where: { countId: prev.id } });
    row = await tx.stockCount.update({ where: { id: prev.id }, data });
  } else {
    const code = formatDocCode("KK", await nextSequence(h.branchId, "KK", "", tx));
    row = await tx.stockCount.create({ data: { ...data, code } });
  }
  if (!d.draft) await finishCount(tx, h, row.id);
  return row.id;
}
export async function finishCount(tx: Tx, h: Header, id: string) {
  const row = await tx.stockCount.findFirst({
    where: { id, branchId: h.branchId, draft: true },
    include: { items: true },
  });
  if (!row) throw ruleViolation("Phiếu kiểm không còn ở trạng thái tạm");
  const doc = { ...h, businessDay: row.businessDay };
  await checkPeriod(tx, doc);
  for (const l of row.items) {
    const i = await material(tx, h.branchId, l.ingredientId);
    const b = await balance(tx, i, row.businessDay);
    if (b.qty !== Number(l.expected))
      throw ruleViolation("Tồn kho " + i.name + " đã thay đổi, cần đếm lại và lập phiếu mới");
    const v = await move(tx, doc, i, Number(l.actual) - b.qty, {
      kind: "COUNT",
      sourceId: id,
      sourceCode: row.code,
      itemId: l.id,
    });
    await tx.stockCountItem.update({ where: { id: l.id }, data: { varianceValue: v.value } });
  }
  await tx.stockCount.update({ where: { id }, data: { draft: false } });
  return id;
}
export async function issue(tx: Tx, h: Header, d: Op<"issue">) {
  const i = await material(tx, h.branchId, d.ingredientId);
  const row = await tx.internalIssue.create({
    data: { ...h, ingredientId: i.id, kind: d.kind, reason: d.reason, qtyMilli: d.qtyMilli },
  });
  await move(tx, h, i, -d.qtyMilli, {
    kind: d.kind,
    sourceId: row.id,
    sourceCode: "XK-" + row.id.slice(-8),
    note: d.reason,
  });
  return row.id;
}
export async function produce(tx: Tx, h: Header, d: Op<"produce">) {
  const i = await material(tx, h.branchId, d.ingredientId);
  if (i.kind !== "SEMI") throw badRequest("Chỉ sản xuất bán thành phẩm");
  const recipes = await tx.recipe.findMany({
    where: { branchId: h.branchId, target: "SEMI", targetId: i.id },
  });
  if (!recipes.length) throw ruleViolation("Chưa có công thức sản xuất");
  const row = await tx.productionOrder.create({
    data: { ...h, ingredientId: i.id, qtyMilli: d.qtyMilli, value: 0 },
  });
  const src = { sourceId: row.id, sourceCode: "SX-" + row.id.slice(-8) };
  let total = 0;
  for (const r of recipes) {
    const ingredient = await material(tx, h.branchId, r.ingredientId);
    const qtyMilli = scale(Number(r.qtyMilli), d.qtyMilli);
    const v = await move(tx, h, ingredient, -qtyMilli, { kind: "CONSUME", ...src });
    if (v.before < qtyMilli)
      throw ruleViolation("Không đủ nguyên liệu sản xuất · " + ingredient.name);
    await tx.productionOrderItem.create({
      data: { productionId: row.id, ingredientId: ingredient.id, qtyMilli, value: -v.value },
    });
    total -= v.value;
  }
  await tx.productionOrder.update({ where: { id: row.id }, data: { value: total } });
  await move(
    tx,
    h,
    i,
    d.qtyMilli,
    { kind: "PRODUCE", ...src },
    i.costMode === "FIXED" ? undefined : total,
  );
  return row.id;
}
