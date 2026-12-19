import { it, expect } from "vitest";
import { ensureSeed, userId } from "./helpers";
import { newId } from "@/lib/id";
import { prisma } from "@/lib/db";
import { openOrder, addItems } from "@/modules/orders/orders";
import { ensureOpenShift } from "./helpers";
import { ensurePaymentMethods } from "@/modules/payments/methods";
import { collectPayment } from "@/modules/payments/payments";
import { today } from "@/modules/reports/sales";
import { salesAnalysis } from "@/modules/reports/analysis";
import {
  ask,
  readTotals,
  assistantDesk,
  changeSchedule,
  reportOnSchedule,
} from "@/modules/extensions/assistant";
it("T6G.1–4 Chỉ đọc số tổng hợp, 20 câu khớp báo cáo, giới hạn quyền và lịch", async () => {
  const branchId = (await ensureSeed()).branch.id,
    user = { branchId, userId: await userId("minh"), roleCode: "OWNER" };
  const a = { ...user, userName: "Minh" };
  await ensureOpenShift(a);
  const methodId = (await ensurePaymentMethods(branchId)).find((m) => m.kind === "CASH")!.id;
  const categoryId = (await prisma.category.create({ data: { branchId, name: "Câu hỏi" } })).id;
  const productId = (
    await prisma.product.create({
      data: { branchId, categoryId, name: "Món thử trợ lý", code: "TEST6G", price: 100000 },
    })
  ).id;
  const { id } = await openOrder(a, { type: "TAKEAWAY", guestCount: 3 });
  await addItems(a, id, null, [{ productId, quantity: 2 }]);
  await collectPayment(a, id, null, { methodId, amount: 200000, print: false, openDrawer: false });
  await expect(ask({ ...user, roleCode: "MANAGER" }, { text: "Doanh thu" })).rejects.toThrow();
  await expect(readTotals(user, { text: "Xóa hóa đơn" })).rejects.toThrow();
  await expect(readTotals(user, { text: "Cho xem số điện thoại khách" })).rejects.toThrow();
  const before = await prisma.order.count({ where: { branchId } });
  const day = await today(branchId),
    s = await salesAnalysis(branchId, { from: day, to: day });
  const groups = {
    revenue: [
      "Doanh thu?",
      "Doanh số hôm nay",
      "Bán được bao nhiêu",
      "Tổng thu",
      "Doanh thu 1 ngày qua",
    ],
    guests: ["Mấy khách", "Lượng khách hôm nay", "Bao nhiêu lượt khách", "Số khách"],
    receipts: ["Mấy hóa đơn", "Số đơn", "Bao nhiêu đơn", "Số hóa đơn hôm nay"],
    refunds: ["Tiền hoàn", "Hoàn bao nhiêu", "Hoàn tiền hôm nay"],
    itemsAmount: ["Tiền hàng", "Tiền món"],
    remain: ["Còn lại sau phí", "Doanh thu sau hoàn"],
  };
  let n = 0;
  for (const [metric, texts] of Object.entries(groups))
    for (const text of texts) {
      const r = await readTotals(user, { text });
      expect(r.total).toBe(s.total[metric as keyof typeof s.total]);
      n++;
    }
  expect(n).toBe(20);
  expect((await readTotals(user, { text: "Món bán chạy" })).total).toBe(
    Math.max(...s.items.map((r) => r.qty / 1000)),
  );
  const report = await ask(user, { text: "Doanh thu 0912345678" });
  expect(JSON.stringify(report)).not.toContain("0912345678");
  expect(
    JSON.stringify(await prisma.assistantConversation.findMany({ where: { branchId } })),
  ).not.toContain("0912345678");
  expect(await prisma.order.count({ where: { branchId } })).toBe(before);
  await changeSchedule(a, user, { frequency: "daily", hour: 0, budget: 1000 }, newId());
  await reportOnSchedule(branchId, day);
  expect((await assistantDesk(user)).last?.topic).toBe("revenue");
  await changeSchedule(a, user, { frequency: "off", hour: 0, budget: 0 }, newId());
}, 30000);
