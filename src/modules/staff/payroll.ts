import "server-only";
import { type Tx } from "@/lib/db";
import { badRequest, ruleViolation } from "@/lib/errors";
import { toMilli } from "@/lib/quantity";
import { dayRange } from "@/modules/reports/sales";
import { addDays } from "@/modules/reports/shared";
import { salaryVoucher, header, currentDay, amount } from "@/modules/inventory/ledger";
import { type AuditActor } from "@/modules/audit/audit";
import { newId } from "@/lib/id";
import { contract, day, earnings, itemCommission, money } from "./pay";
import { z } from "zod";

const id = z.string().length(26);
export const payCommands = [
  z.object({ op: z.literal("contract"), employeeId: id, effective: day, ...contract.shape }),
  z.object({ op: z.literal("period"), start: day, end: day }),
  z.object({ op: z.literal("estimate"), id }),
  z.object({ op: z.literal("lock"), id }),
  z.object({ op: z.literal("advance"), employeeId: id, amount: money.min(1), accountId: id }),
  z.object({ op: z.literal("pay"), id, accountId: id }),
] as const;
type Pay = z.output<(typeof payCommands)[number]>;
export type Slip = ReturnType<typeof earnings> & { name: string; title: string };
export async function mutable(tx: Tx, branchId: string, date: string) {
  if (
    await tx.payroll.findFirst({
      where: { branchId, status: "LOCKED", start: { lte: date }, end: { gte: date } },
    })
  )
    throw ruleViolation("Kỳ lương đã chốt, không sửa công hoặc lương.");
}

// Chỉ tính đơn đã hoàn tất của người phụ trách. Hoàn ở kỳ sau ghi âm trong kỳ hoàn.
async function calculate(tx: Tx, branchId: string, start: string, end: string) {
  const span = { gte: start, lte: end };
  const staff = await tx.employee.findMany({
    where: { branchId, joined: { lte: end }, OR: [{ leftOn: null }, { leftOn: { gte: start } }] },
    include: {
      shifts: { where: { day: span }, include: { sheet: true, shift: true } },
      commissions: { where: { effective: { lte: end } }, orderBy: { effective: "desc" } },
    },
    orderBy: { id: "asc" },
  });
  const advances = await tx.wageAdvance.findMany({ where: { branchId, day: span } });
  const period = await dayRange(branchId, start, end);
  const sales = await tx.order.findMany({
    where: { branchId, completedAt: { gte: period.start, lt: period.end }, status: "COMPLETED" },
    select: {
      staffId: true,
      total: true,
      items: {
        where: { parentId: null, status: { not: "CANCELLED" } },
        select: { id: true, productId: true, quantity: true },
      },
    },
  });
  const refunds = await tx.refund.findMany({
    where: { branchId, businessDay: span },
    include: {
      order: { select: { staffId: true, items: { select: { id: true, productId: true } } } },
      items: true,
    },
  });
  const categories = new Map(
    (
      await tx.product.findMany({ where: { branchId }, select: { id: true, categoryId: true } })
    ).map((p) => [p.id, p.categoryId]),
  );
  return staff.flatMap((e) => {
    const terms = e.commissions[0];
    const advance = advances.filter((x) => x.employeeId === e.id).reduce((n, r) => n + r.amount, 0);
    if (!terms) {
      if (advance || e.shifts.some((r) => r.sheet))
        throw ruleViolation("Chưa thiết lập lương cho " + e.name);
      return [];
    }
    if (terms.effective > start && terms.effective > e.joined)
      throw ruleViolation("Mức lương đổi giữa kỳ, hãy tách kỳ tại " + terms.effective);
    if (e.shifts.some((s) => s.sheet?.status === "WORK" && s.sheet.departed === null))
      throw ruleViolation(e.name + " còn thiếu giờ ra");
    const c = contract.parse(terms);
    let revenue = 0,
      commission = 0;
    const per = (p: string | null, q: number) =>
      itemCommission(c.targets, p, categories.get(p ?? ""), q);
    if (e.userId) {
      for (const r of sales)
        if (r.staffId === e.userId) {
          revenue += r.total;
          for (const i of r.items) commission += per(i.productId, toMilli(i.quantity));
        }
      for (const r of refunds)
        if (r.order.staffId === e.userId) {
          revenue -= r.amount;
          for (const i of r.items)
            commission -= per(
              r.order.items.find((row) => row.id === i.orderItemId)?.productId ?? null,
              toMilli(i.quantity),
            );
        }
    }
    const summary = {
      name: e.name,
      title: e.title,
      ...earnings(c, e.shifts, revenue, commission, advance),
    };
    return [{ employeeId: e.id, summary, net: amount(summary.net), advance }];
  });
}
export async function changePay(tx: Tx, a: AuditActor, d: Pay) {
  const { branchId } = a;
  const today = await currentDay(branchId);
  if (d.op === "contract" || d.op === "advance") {
    const employeeId = d.employeeId;
    const e = await tx.employee.findFirst({ where: { id: employeeId, branchId } });
    if (!e) throw badRequest("Không tìm thấy nhân viên");
    if (d.op === "advance") {
      if (e.joined > today || (e.leftOn && e.leftOn < today))
        throw badRequest("Nhân viên không còn làm việc");
      await mutable(tx, branchId, today);
      const id = newId();
      const voucherId = await salaryVoucher(
        tx,
        header(a, today),
        id,
        d.amount,
        { accountId: d.accountId },
        "Ứng lương",
      );
      await tx.wageAdvance.create({
        data: { id, branchId, employeeId, amount: d.amount, voucherId, day: today },
      });
      return id;
    }
    await mutable(tx, branchId, d.effective);
    const seen = new Set<string>();
    for (const t of d.targets) {
      const where = { branchId, id: t.id, deletedAt: null };
      if (
        seen.has(t.id) ||
        !(t.kind === "PRODUCT"
          ? await tx.product.count({ where })
          : await tx.category.count({ where }))
      )
        throw badRequest("Món hoặc nhóm hoa hồng trùng hoặc không tồn tại");
      seen.add(t.id);
    }
    const data = { ...contract.parse(d), employeeId, effective: d.effective };
    return (
      await tx.commission.upsert({
        where: { employeeId_effective: { employeeId, effective: d.effective } },
        create: data,
        update: data,
      })
    ).id;
  }
  if (d.op === "period") {
    const { start, end } = d;
    if (end < start || end > addDays(start, 365)) throw badRequest("Kỳ lương không hợp lệ");
    if (await tx.payroll.count({ where: { branchId, start: { lte: end }, end: { gte: start } } }))
      throw ruleViolation("Đã có kỳ lương trùng ngày");
    return (
      await tx.payroll.create({
        data: { branchId, start, end, status: "DRAFT", createdBy: a.userId! },
      })
    ).id;
  }
  if (d.op === "pay") {
    const line = await tx.payrollItem.findFirst({
      where: { id: d.id, payroll: { branchId, status: "LOCKED" } },
    });
    if (!line) throw ruleViolation("Chỉ trả lương sau khi chốt");
    if (line.paidAt) return line.id;
    const voucherId = await salaryVoucher(tx, header(a, today), line.id, line.net, {
      accountId: d.accountId,
    });
    await tx.payrollItem.update({
      where: { id: line.id },
      data: { paidAt: new Date(), voucherId },
    });
    return line.id;
  }
  const p = await tx.payroll.findFirst({
    where: { id: d.id, branchId },
    include: { items: { orderBy: { employeeId: "asc" } } },
  });
  if (!p || p.status === "LOCKED") throw ruleViolation("Không thể sửa bảng lương đã chốt");
  const next = await calculate(tx, branchId, p.start, p.end);
  if (!next.length) throw ruleViolation("Chưa có nhân viên được thiết lập mức lương trong kỳ");
  if (d.op === "lock") {
    if (p.status !== "ESTIMATE" || p.end > today)
      throw ruleViolation("Chỉ chốt kỳ đã tạm tính và đã đến ngày kết thúc");
    // JSON từ MySQL có thể trả về các trường theo thứ tự khác.
    if (
      p.items.length !== next.length ||
      next.some(
        (r, i) =>
          r.employeeId !== p.items[i].employeeId ||
          Object.entries(r.summary).some(
            ([k, v]) => (p.items[i].summary as Record<string, unknown>)[k] !== v,
          ),
      )
    )
      throw ruleViolation("Dữ liệu đã thay đổi, hãy tạm tính lại trước khi chốt");
    if (next.some((r) => r.net < 0))
      throw ruleViolation("Có số thực nhận âm. Đối chiếu khoản ứng và giảm trừ.");
    await tx.payroll.update({
      where: { id: p.id },
      data: { status: "LOCKED", lockedAt: new Date() },
    });
  } else {
    await tx.payrollItem.deleteMany({ where: { payrollId: p.id } });
    await tx.payrollItem.createMany({ data: next.map((r) => ({ ...r, payrollId: p.id })) });
    await tx.payroll.update({ where: { id: p.id }, data: { status: "ESTIMATE" } });
  }
  return p.id;
}
