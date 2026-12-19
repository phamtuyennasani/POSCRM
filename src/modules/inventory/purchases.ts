import { newId } from "@/lib/id";
import "server-only";
import { badRequest, notFound, ruleViolation } from "@/lib/errors";
import { allocate, mulRatio, sum } from "@/lib/money";
import type { Tx } from "@/lib/db";
import { nextSequence, formatDocCode } from "@/modules/sequences/sequences";
import {
  account,
  amount,
  checkPeriod,
  distinct,
  entry,
  material,
  move,
  scale,
  type Header,
} from "./ledger";
import type { Op } from "./schemas";

async function supplier(tx: Tx, branchId: string, id: string) {
  const s = await tx.supplier.findFirst({ where: { id, branchId } });
  if (!s) throw notFound("Nhà cung cấp không tồn tại");
  return s;
}
export async function payDebt(tx: Tx, h: Header, d: Op<"pay">) {
  const s = await supplier(tx, h.branchId, d.supplierId);
  const where = { branchId: h.branchId, supplierId: s.id, draft: false };
  const bills = await tx.purchaseOrder.aggregate({ where, _sum: { total: true, paid: true } });
  const returns = await tx.purchaseReturn.aggregate({
    where: { purchase: where },
    _sum: { amount: true },
  });
  const paid = await tx.cashEntry.aggregate({
    where: { branchId: h.branchId, supplierId: s.id, source: "PAY" },
    _sum: { amount: true },
  });
  const debt =
    s.openingDebt +
    (bills._sum.total ?? 0) -
    (bills._sum.paid ?? 0) -
    (returns._sum.amount ?? 0) +
    (paid._sum.amount ?? 0);
  if (d.amount > debt) throw ruleViolation("Số tiền vượt công nợ nhà cung cấp");

  return (
    await entry(tx, h, d.accountId, -d.amount, "PAY", newId(), "Trả nợ nhà cung cấp", {
      supplierId: s.id,
      note: s.name,
    })
  ).id;
}
export async function createPurchase(tx: Tx, h: Header, d: Op<"purchase">) {
  const { branchId } = h;
  await supplier(tx, branchId, d.supplierId);
  distinct(d.items.map((i) => i.ingredientId));
  if (d.paid && !d.accountId) throw badRequest("Chọn quỹ thanh toán");
  if (d.accountId) await account(tx, branchId, d.accountId);
  const gross = d.items.map((i) => amount(mulRatio(i.price, i.quantity, 1000)));
  const subtotal = amount(sum(gross) - d.discount);
  if (subtotal < 0) throw badRequest("Giảm giá vượt giá trị hàng nhập");
  const fees = sum(d.costs.map((c) => c.amount));
  const total = amount(subtotal + fees);
  if (d.paid > total) throw badRequest("Thanh toán vượt tổng phải trả");
  const net = allocate(subtotal, gross);
  const costs = allocate(fees, gross.some(Boolean) ? gross : d.items.map((i) => i.quantity));
  const items = [];
  for (const [k, line] of d.items.entries()) {
    const i = await material(tx, branchId, line.ingredientId);
    const factor =
      line.unit === i.unit
        ? 1000
        : Number(i.conversions.find((c) => c.unit === line.unit)?.factorMilli);
    if (!factor) throw badRequest("Đơn vị chưa được cấu hình cho " + i.name);
    items.push({
      ...line,
      qtyMilli: scale(line.quantity, factor),
      net: net[k],
      value: net[k] + costs[k],
    });
  }
  const data = {
    ...h,
    supplierId: d.supplierId,
    draft: true,
    discount: d.discount,
    total,
    paid: d.paid,
    accountId: d.accountId ?? null,
    items: { create: items },
    costs: { create: d.costs },
  };
  let row;
  if (d.replaceId) {
    const prev = await tx.purchaseOrder.findFirst({
      where: { branchId, id: d.replaceId, draft: true },
    });
    if (!prev) throw ruleViolation("Phiếu nhập không còn ở trạng thái tạm");
    await checkPeriod(tx, { ...h, businessDay: prev.businessDay });
    await tx.purchaseOrderItem.deleteMany({ where: { purchaseId: prev.id } });
    await tx.purchaseCost.deleteMany({ where: { purchaseId: prev.id } });
    row = await tx.purchaseOrder.update({ where: { id: prev.id }, data });
  } else {
    const code = formatDocCode("PN", await nextSequence(branchId, "PN", "", tx));
    row = await tx.purchaseOrder.create({ data: { ...data, code } });
  }
  if (!d.draft) await finishPurchase(tx, h, row.id);
  return row.id;
}
export async function finishPurchase(tx: Tx, h: Header, id: string) {
  const row = await tx.purchaseOrder.findFirst({
    where: { id, branchId: h.branchId, draft: true },
    include: { items: true },
  });
  if (!row) throw ruleViolation("Phiếu nhập không còn ở trạng thái tạm");
  const doc = { ...h, businessDay: row.businessDay };
  await checkPeriod(tx, doc);
  for (const line of row.items) {
    const i = await material(tx, h.branchId, line.ingredientId);
    await move(
      tx,
      doc,
      i,
      Number(line.qtyMilli),
      { sourceId: id, sourceCode: row.code, kind: "PURCHASE", itemId: line.id },
      i.costMode === "FIXED" ? undefined : line.value,
    );
  }
  if (row.paid)
    await entry(tx, doc, row.accountId!, -row.paid, "PURCHASE", id, "Nhập hàng " + row.code, {
      supplierId: row.supplierId,
    });
  await tx.purchaseOrder.update({ where: { id }, data: { draft: false } });
  return id;
}
export async function returnPurchase(tx: Tx, h: Header, d: Op<"return">) {
  const item = await tx.purchaseOrderItem.findFirst({
    where: { id: d.itemId, purchase: { branchId: h.branchId, draft: false } },
    include: { purchase: true },
  });
  if (!item) throw notFound("Không có dòng nhập hàng này");
  const prev = await tx.purchaseReturn.aggregate({
    where: { branchId: h.branchId, itemId: item.id },
    _sum: { qtyMilli: true },
  });
  const before = Number(prev._sum.qtyMilli),
    total = Number(item.qtyMilli),
    next = before + d.qtyMilli;
  if (next > total) throw ruleViolation("Trả vượt số lượng đã nhập");
  const part = (v: number) => mulRatio(v, next, total) - mulRatio(v, before, total);
  const i = await material(tx, h.branchId, item.ingredientId);
  // Nhà cung cấp chỉ giảm nợ phần tiền hàng sau giảm giá. Chi phí vận chuyển đã phát sinh vẫn giữ lại.
  const row = await tx.purchaseReturn.create({
    data: {
      ...h,
      purchaseId: item.purchaseId,
      itemId: item.id,
      qtyMilli: d.qtyMilli,
      amount: part(item.net),
      value: part(item.value),
    },
  });
  await move(
    tx,
    h,
    i,
    -d.qtyMilli,
    { sourceId: row.id, sourceCode: "Trả " + item.purchase.code, kind: "RETURN", itemId: item.id },
    i.costMode === "FIXED" ? undefined : -row.value,
  );
  return row.id;
}
