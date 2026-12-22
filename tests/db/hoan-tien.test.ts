import { afterAll, beforeAll, describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/db";
import { mulRatio } from "@/lib/money";
import { findSession } from "@/modules/auth/session";
import { actorOf } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { saveProduct } from "@/modules/menu/products";
import { createCategory } from "@/modules/menu/categories";
import { getSettings, updateSettings } from "@/modules/settings/settings";
import { addItems, openOrder, setWeight } from "@/modules/orders/orders";
import { setItemDiscount, setOrderDiscount } from "@/modules/orders/discounts";
import { collectPayment } from "@/modules/payments/payments";
import { ensurePaymentMethods } from "@/modules/payments/methods";
import { processOnce, retryJob } from "@/modules/queue/queue";
import { MockEInvoiceProvider } from "@/modules/einvoice/mock-provider";
import { setEInvoiceProvider } from "@/modules/einvoice/service";
import type { EInvoiceInput, EInvoiceLine } from "@/modules/einvoice/provider";
import { createRefund, listRefunds, refundBasis } from "@/modules/refunds/refunds";
import { getShift } from "@/modules/shifts/shifts";
import { dayReport, shiftReport, today } from "@/modules/reports/sales";
import { getInvoice, listInvoices } from "@/modules/reports/invoices";
import * as refundsRoute from "@/app/api/refunds/route";
import * as basisRoute from "@/app/api/orders/[id]/refund/route";
import {
  ensureOpenShift,
  ensureSeed,
  loginAs,
  noParams,
  params,
  request,
  resetUser,
  userId,
} from "./helpers";

// 2.2 Hoàn tiền (KE-HOACH 5.4 "Quy tắc hoàn tiền"): T2.5, T2.6, T2.17.

let actor: ReturnType<typeof actorOf>;
let branchId = "";
let saved: Awaited<ReturnType<typeof getSettings>>;
let cash = "";
let bank = "";
let shiftId = "";
const ids: Record<string, string> = {};
const mock = new MockEInvoiceProvider("success");

/** Đơn mang về thu đủ bằng tiền mặt qua luồng thật: lẩu, 6 lon bia (giảm 15.000), cá theo cân. */
async function sell(opts: { discounts?: boolean } = {}) {
  const o = await openOrder(actor, { type: "TAKEAWAY" });
  await addItems(actor, o.id, null, [
    { productId: ids.lau, quantity: 1 },
    { productId: ids.bia, quantity: 6 },
    { productId: ids.ca },
  ]);
  const item = (productId: string) =>
    prisma.orderItem.findFirstOrThrow({ where: { orderId: o.id, productId } });
  await setWeight(actor, o.id, null, (await item(ids.ca)).id, "1.35");
  if (opts.discounts) {
    await setItemDiscount(
      actor,
      o.id,
      null,
      (await item(ids.bia)).id,
      { type: "AMOUNT", value: 15_000, reason: "Khách quen" },
      null,
    );
    await setOrderDiscount(
      actor,
      o.id,
      null,
      { type: "PERCENT", value: 1000, reason: "Sinh nhật" },
      null,
    );
  }
  const order = await prisma.order.findUniqueOrThrow({ where: { id: o.id } });
  await collectPayment(actor, o.id, null, {
    methodId: cash,
    amount: order.total,
    buyer: null,
    print: false,
  });
  return {
    orderId: o.id,
    total: order.total,
    lau: (await item(ids.lau)).id,
    bia: (await item(ids.bia)).id,
    ca: (await item(ids.ca)).id,
  };
}

async function run(rounds = 3) {
  for (let i = 0; i < rounds; i++) await processOnce(100);
}

async function snapshot(orderId: string) {
  const o = await prisma.order.findUniqueOrThrow({
    where: { id: orderId },
    include: {
      items: { orderBy: { id: "asc" } },
      payments: { orderBy: { id: "asc" } },
      surcharges: true,
    },
  });
  return JSON.parse(
    JSON.stringify({ ...o, updatedAt: undefined, version: undefined }, (_k, v) =>
      typeof v === "bigint" ? String(v) : v,
    ),
  );
}

beforeAll(async () => {
  await ensureSeed();
  for (const u of ["mai", "hoa"]) await resetUser(u);
  const s = (await findSession(await loginAs("minh", "chuquan123")))!;
  actor = actorOf(s, { deviceName: null, ip: null, userAgent: null, token: null });
  branchId = actor.branchId;
  saved = await getSettings(branchId);
  await updateSettings(actor, {
    "store.name": "Nhà hàng Thử",
    "store.taxCode": "0101234567",
    "store.address": "1 Lê Lợi, Hà Nội",
    "tax.method": "DEDUCTION",
    "tax.pricesIncludeTax": true,
    "rounding.step": 1000,
    "order.autoSendOnPayment": true,
    "receipt.autoPrint": false,
    "payment.openDrawerOnCash": false,
    "einvoice.provider": "mock",
  });
  setEInvoiceProvider(mock);
  const station = await prisma.station.findFirstOrThrow({ where: { branchId, name: "Bếp nóng" } });
  const cat = await createCategory(actor, {
    name: "Hoàn tiền món",
    stationId: station.id,
    active: true,
  });
  const mk = async (name: string, price: number, taxRate: string, unit: string, byWeight = false) =>
    (
      await saveProduct(actor, null, {
        name,
        categoryId: cat.id,
        price,
        unit,
        kind: "NORMAL",
        taxRate,
        byWeight,
        active: true,
      } as never)
    ).id;
  ids.lau = await mk("HT lẩu thái", 333_333, "R8", "nồi");
  ids.bia = await mk("HT bia lon", 25_000, "R10", "lon");
  ids.ca = await mk("HT cá chẽm", 450_000, "R8", "kg", true);
  const methods = await ensurePaymentMethods(branchId);
  cash = methods.find((m) => m.kind === "CASH")!.id;
  bank = methods.find((m) => m.kind === "BANK")!.id;
  shiftId = await ensureOpenShift(actor);
});

afterAll(async () => {
  setEInvoiceProvider(null);
  await updateSettings(actor, {
    "store.name": saved["store.name"],
    "store.taxCode": saved["store.taxCode"],
    "store.address": saved["store.address"],
    "tax.method": saved["tax.method"],
    "tax.pricesIncludeTax": saved["tax.pricesIncludeTax"],
    "rounding.step": saved["rounding.step"],
    "order.autoSendOnPayment": saved["order.autoSendOnPayment"],
    "receipt.autoPrint": saved["receipt.autoPrint"],
    "payment.openDrawerOnCash": saved["payment.openDrawerOnCash"],
    "einvoice.provider": saved["einvoice.provider"],
  });
  await prisma.rolePermission.deleteMany({
    where: { permission: P.REFUND, role: { branchId, code: "CASHIER" } },
  });
});

describe("T2.5 hoàn tiền một phần", () => {
  it("tiền hoàn đúng, ca ghi nhận đúng, đơn gốc không bị sửa", async () => {
    mock.mode = "success";
    const sale = await sell({ discounts: true });
    await run();
    const before = await snapshot(sale.orderId);
    const shiftBefore = (await getShift(branchId, shiftId)).summary;
    const basis = await refundBasis(branchId, sale.orderId);
    expect(basis).toMatchObject({ total: sale.total, refundedTotal: 0, remaining: sale.total });
    expect(basis.defaultMethodId).toBe(cash);
    expect(basis.shiftOpen).toBe(true);
    const bia = basis.lines.find((l) => l.id === sale.bia)!;
    expect(bia).toMatchObject({ soldQty: 6000, refundedQty: 0 });
    // Tiền thực trả của các món cộng phần làm tròn đúng bằng tổng đơn
    expect(
      basis.lines.reduce((s, l) => s + l.payable, 0) +
        basis.surcharges.reduce((s, x) => s + x.payable, 0),
    ).toBe(
      sale.total - (await prisma.order.findUniqueOrThrow({ where: { id: sale.orderId } })).rounding,
    );

    const token = await loginAs("minh", "chuquan123");
    const res = await refundsRoute.POST(
      request("/api/refunds", {
        token,
        body: {
          orderId: sale.orderId,
          lines: [{ id: sale.bia, quantity: 2 }],
          methodId: cash,
          reason: "Bia hỏng, khách trả 2 lon",
          print: false,
        },
      }),
      noParams,
    );
    expect(res.status).toBe(200);
    const out = (await res.json()) as { id: string; code: string; amount: number };
    const expected = mulRatio(bia.payable, 2000, 6000);
    expect(out.amount).toBe(expected);
    expect(out.code).toMatch(/^PH-\d{6}$/);

    const refund = await prisma.refund.findUniqueOrThrow({
      where: { id: out.id },
      include: { items: true },
    });
    expect(refund).toMatchObject({
      orderId: sale.orderId,
      shiftId,
      kind: "CASH",
      amount: expected,
      full: false,
      reason: "Bia hỏng, khách trả 2 lon",
      approvedBy: null,
    });
    expect(refund.items).toHaveLength(1);
    expect(refund.items[0]).toMatchObject({
      kind: "ITEM",
      orderItemId: sale.bia,
      amount: expected,
    });
    expect(Number(refund.items[0].quantity)).toBe(2);

    // Đơn gốc giữ nguyên: món, tiền, khoản thu
    expect(await snapshot(sale.orderId)).toEqual(before);

    // Ca: tiền mặt lý thuyết giảm đúng số hoàn
    const shiftAfter = (await getShift(branchId, shiftId)).summary;
    expect((shiftAfter.cashRefunds ?? 0) - (shiftBefore.cashRefunds ?? 0)).toBe(expected);
    expect(shiftBefore.expectedCash - shiftAfter.expectedCash).toBe(expected);
    expect((shiftAfter.refunds?.count ?? 0) - (shiftBefore.refunds?.count ?? 0)).toBe(1);

    // Báo cáo ca: có hoàn tiền, doanh thu thuần
    const sr = await shiftReport(branchId, shiftId);
    expect(sr.refunds.list.some((r) => r.code === out.code)).toBe(true);
    expect(sr.netRevenue).toBe(sr.revenue - sr.refunds.amount);
    expect(sr.cash?.cashRefunds).toBe(shiftAfter.cashRefunds);

    // Chi tiết, danh sách hóa đơn hiện phần đã hoàn
    const detail = await getInvoice(branchId, sale.orderId);
    expect(detail.refunded).toBe(expected);
    expect(detail.refunds[0]).toMatchObject({ code: out.code, summary: "2 HT bia lon" });
    const list = await listInvoices(branchId, { q: before.code });
    expect(list.rows[0].refunded).toBe(expected);

    // Nhật ký: lý do, việc nhạy cảm
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: "refund.create", entityId: sale.orderId },
    });
    expect(log.reason).toBe("Bia hỏng, khách trả 2 lon");
    expect(log.sensitive).toBe(true);
    ids.partialOrder = sale.orderId;
  });

  it("cần quyền hoàn tiền, thu ngân phải có PIN quản lý, bắt buộc lý do", async () => {
    const orderId = ids.partialOrder;
    const body = {
      orderId,
      lines: [
        {
          id: (await refundBasis(branchId, orderId)).lines.find((l) => l.name === "HT lẩu thái")!
            .id,
          quantity: 1,
        },
      ],
      methodId: cash,
      reason: "Lên nhầm món",
      print: false,
    };
    let cashier = await loginAs("mai", "1111");
    let res = await refundsRoute.POST(request("/api/refunds", { token: cashier, body }), noParams);
    expect(res.status).toBe(403);
    res = await basisRoute.GET(
      request(`/api/orders/${orderId}/refund`, { token: cashier }),
      params({ id: orderId }),
    );
    expect(res.status).toBe(403);

    const role = await prisma.role.findFirstOrThrow({ where: { branchId, code: "CASHIER" } });
    await prisma.rolePermission.create({
      data: { roleId: role.id, permission: P.REFUND, scope: "APPROVAL" },
    });
    cashier = await loginAs("mai", "1111");
    res = await basisRoute.GET(
      request(`/api/orders/${orderId}/refund`, { token: cashier }),
      params({ id: orderId }),
    );
    expect(res.status).toBe(200);
    res = await refundsRoute.POST(request("/api/refunds", { token: cashier, body }), noParams);
    expect((await res.json()).error.code).toBe("APPROVAL_REQUIRED");
    const approval = { "x-approval": JSON.stringify({ userId: await userId("hoa"), pin: "2222" }) };
    res = await refundsRoute.POST(
      request("/api/refunds", {
        token: cashier,
        body: { ...body, reason: " " },
        headers: approval,
      }),
      noParams,
    );
    expect(res.status).toBe(400);
    res = await refundsRoute.POST(
      request("/api/refunds", { token: cashier, body, headers: approval }),
      noParams,
    );
    expect(res.status).toBe(200);
    const { id } = (await res.json()) as { id: string };
    const r = await prisma.refund.findUniqueOrThrow({ where: { id } });
    expect(r.createdBy).toBe(await userId("mai"));
    expect(r.approvedBy).toBe(await userId("hoa"));
  });

  it("không hoàn quá số đã bán, không hoàn hóa đơn chưa thu đủ", async () => {
    const orderId = ids.partialOrder;
    const basis = await refundBasis(branchId, orderId);
    const bia = basis.lines.find((l) => l.name === "HT bia lon")!;
    await expect(
      createRefund(actor, null, {
        orderId,
        lines: [{ id: bia.id, quantity: 5 }],
        methodId: cash,
        reason: "Thử",
        print: false,
      }),
    ).rejects.toThrow("chỉ còn hoàn được 4");
    const open = await openOrder(actor, { type: "TAKEAWAY" });
    await expect(refundBasis(branchId, open.id)).rejects.toThrow("Chỉ hoàn tiền hóa đơn đã thu đủ");
  });
});

describe("T2.6 hoàn tiền kéo theo đúng một yêu cầu điều chỉnh hóa đơn điện tử", () => {
  it("hóa đơn đã phát hành: mỗi phiếu một hóa đơn điều chỉnh giảm, gửi đúng một lần", async () => {
    mock.mode = "success";
    const sale = await sell({ discounts: true });
    await run();
    const inv = await prisma.eInvoice.findUniqueOrThrow({ where: { orderId: sale.orderId } });
    expect(inv.status).toBe("ISSUED");

    const r1 = await createRefund(actor, null, {
      orderId: sale.orderId,
      lines: [{ id: sale.ca, quantity: 0.35 }],
      surchargeIds: [],
      methodId: bank,
      reason: "Cá cân dư",
      print: false,
    });
    const corrections = await prisma.eInvoiceCorrection.findMany({
      where: { einvoiceId: inv.id },
    });
    expect(corrections).toHaveLength(1);
    const c = corrections[0];
    expect(c).toMatchObject({ kind: "ADJUST", status: "PENDING", createdBy: actor.userId });
    expect(c.reason).toBe(`Hoàn tiền ${r1.code}: Cá cân dư`);
    const lines = c.lines as unknown as EInvoiceLine[];
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      kind: "item",
      name: "HT cá chẽm",
      quantity: 0.35,
      vatRate: 8,
    });
    expect(lines.reduce((s, l) => s + l.amountBeforeTax + l.vatAmount, 0)).toBe(-r1.amount);
    expect(
      (await prisma.refund.findUniqueOrThrow({ where: { id: r1.id } })).einvoiceCorrectionId,
    ).toBe(c.id);
    const jobs = await prisma.outboxJob.findMany({
      where: { dedupeKey: `einvoice-correct:${c.id}` },
    });
    expect(jobs).toHaveLength(1);

    await run();
    const done = await prisma.eInvoiceCorrection.findUniqueOrThrow({ where: { id: c.id } });
    expect(done.status).toBe("ISSUED");
    expect(mock.created.get(c.id)).toBe(1);
    const payload = done.payload as unknown as EInvoiceInput;
    expect(payload.total).toBe(-r1.amount);
    expect(payload.taxBreakdown).toEqual([
      { vatRate: 8, amountBeforeTax: lines[0].amountBeforeTax, vatAmount: lines[0].vatAmount },
    ]);
    expect((await prisma.eInvoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe(
      "ADJUSTED",
    );
    // Chạy lại việc đã xong: không gửi lần nữa
    await retryJob(jobs[0].id);
    await run();
    expect(mock.created.get(c.id)).toBe(1);

    // Phiếu thứ hai, hoàn nốt phần còn lại: vẫn là điều chỉnh (hóa đơn đã điều chỉnh), thêm đúng một yêu cầu
    const basis = await refundBasis(branchId, sale.orderId);
    const r2 = await createRefund(actor, null, {
      orderId: sale.orderId,
      lines: basis.lines
        .filter((l) => l.soldQty > l.refundedQty)
        .map((l) => ({ id: l.id, quantity: (l.soldQty - l.refundedQty) / 1000 })),
      methodId: cash,
      reason: "Khách không dùng nữa",
      print: false,
    });
    const all = await prisma.eInvoiceCorrection.findMany({
      where: { einvoiceId: inv.id },
      orderBy: { createdAt: "asc" },
    });
    expect(all).toHaveLength(2);
    expect(all[1].kind).toBe("ADJUST");
    expect(r1.amount + r2.amount).toBe(sale.total);
    await run();
    expect(
      (await prisma.eInvoiceCorrection.findUniqueOrThrow({ where: { id: all[1].id } })).status,
    ).toBe("ISSUED");
  });

  it("hoàn toàn bộ ngay phiếu đầu: hủy hóa đơn điện tử", async () => {
    mock.mode = "success";
    const sale = await sell();
    await run();
    const inv = await prisma.eInvoice.findUniqueOrThrow({ where: { orderId: sale.orderId } });
    const basis = await refundBasis(branchId, sale.orderId);
    const r = await createRefund(actor, null, {
      orderId: sale.orderId,
      lines: basis.lines.map((l) => ({ id: l.id, quantity: l.soldQty / 1000 })),
      methodId: cash,
      reason: "Đồ ăn có vấn đề, hoàn toàn bộ",
      print: false,
    });
    expect(r.amount).toBe(sale.total);
    const list = await prisma.eInvoiceCorrection.findMany({ where: { einvoiceId: inv.id } });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ kind: "CANCEL", lines: null });
    await run();
    expect((await prisma.eInvoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe(
      "CANCELLED",
    );
    expect(mock.cancelled.has(inv.providerInvoiceId!)).toBe(true);
    const rows = await listRefunds(branchId, { q: r.code });
    expect(rows.rows[0]).toMatchObject({
      summary: "Toàn bộ đơn",
      einvoice: { state: "done", kind: "CANCEL", label: "Đã hủy HĐĐT" },
    });
  });

  it("hóa đơn chưa phát hành: chờ phát hành xong rồi mới gửi điều chỉnh", async () => {
    mock.mode = "network-error";
    const sale = await sell();
    await run(1);
    const inv = await prisma.eInvoice.findUniqueOrThrow({ where: { orderId: sale.orderId } });
    expect(inv.status).toBe("PENDING");
    const r = await createRefund(actor, null, {
      orderId: sale.orderId,
      lines: [{ id: sale.lau, quantity: 1 }],
      methodId: cash,
      reason: "Lên nhầm lẩu",
      print: false,
    });
    const [c] = await prisma.eInvoiceCorrection.findMany({ where: { einvoiceId: inv.id } });
    expect(c).toMatchObject({ kind: "ADJUST", status: "PENDING" });
    expect(
      await prisma.outboxJob.findUnique({ where: { dedupeKey: `einvoice-correct:${c.id}` } }),
    ).toBeNull();
    expect((await listRefunds(branchId, { q: r.code })).rows[0].einvoice.state).toBe("waiting");

    mock.mode = "success";
    await prisma.outboxJob.updateMany({
      where: { dedupeKey: `einvoice:${inv.id}` },
      data: { runAt: new Date(Date.now() - 1000) },
    });
    await run();
    expect((await prisma.eInvoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe(
      "ADJUSTED",
    );
    const sent = await prisma.eInvoiceCorrection.findUniqueOrThrow({ where: { id: c.id } });
    expect(sent.status).toBe("ISSUED");
    expect(mock.created.get(c.id)).toBe(1);
  });

  it("hóa đơn điện tử đã hủy trước đó: phiếu hoàn không gửi gì", async () => {
    mock.mode = "success";
    const sale = await sell();
    await run();
    const inv = await prisma.eInvoice.update({
      where: { orderId: sale.orderId },
      data: { status: "CANCELLED" },
    });
    await createRefund(actor, null, {
      orderId: sale.orderId,
      lines: [{ id: sale.bia, quantity: 1 }],
      methodId: cash,
      reason: "Bia hỏng",
      print: false,
    });
    expect(await prisma.eInvoiceCorrection.count({ where: { einvoiceId: inv.id } })).toBe(0);
  });
});

describe("T2.17 hoàn nhiều lần tới hết", () => {
  it("tổng các phiếu bằng đúng số khách đã trả; không hoàn quá; báo cáo ngày có doanh thu thuần", async () => {
    mock.mode = "success";
    const sale = await sell({ discounts: true });
    await run();
    const day = await today(branchId);
    const dayBefore = await dayReport(branchId, day);

    const amounts: number[] = [];
    const steps = [
      { lines: [{ id: sale.bia, quantity: 1 }] },
      { lines: [{ id: sale.ca, quantity: 0.333 }] },
      { lines: [{ id: sale.bia, quantity: 2 }] },
    ];
    for (const s of steps)
      amounts.push(
        (
          await createRefund(actor, null, {
            orderId: sale.orderId,
            ...s,
            methodId: cash,
            reason: "Hoàn từng phần",
            print: false,
          })
        ).amount,
      );
    const basis = await refundBasis(branchId, sale.orderId);
    expect(basis.refundedTotal).toBe(amounts.reduce((a, v) => a + v, 0));
    const last = await createRefund(actor, null, {
      orderId: sale.orderId,
      lines: basis.lines
        .filter((l) => l.soldQty > l.refundedQty)
        .map((l) => ({ id: l.id, quantity: (l.soldQty - l.refundedQty) / 1000 })),
      methodId: cash,
      reason: "Hoàn nốt",
      print: false,
    });
    amounts.push(last.amount);
    expect(amounts.reduce((a, v) => a + v, 0)).toBe(sale.total);
    const lastRow = await prisma.refund.findUniqueOrThrow({
      where: { id: last.id },
      include: { items: true },
    });
    expect(lastRow.full).toBe(true);
    const order = await prisma.order.findUniqueOrThrow({ where: { id: sale.orderId } });
    if (order.rounding)
      expect(lastRow.items.find((i) => i.kind === "ROUNDING")?.amount).toBe(order.rounding);

    // Đã hoàn hết: không hoàn thêm được
    await expect(
      createRefund(actor, null, {
        orderId: sale.orderId,
        lines: [{ id: sale.lau, quantity: 1 }],
        methodId: cash,
        reason: "Thử thêm",
        print: false,
      }),
    ).rejects.toThrow("đã hoàn hết");
    expect((await refundBasis(branchId, sale.orderId)).remaining).toBe(0);

    // Báo cáo ngày lập phiếu: thêm hoàn tiền, doanh thu thuần giảm đúng
    const dayAfter = await dayReport(branchId, day);
    const refunded = amounts.reduce((a, v) => a + v, 0);
    expect(dayAfter.refunds.amount - dayBefore.refunds.amount).toBe(refunded);
    expect(dayAfter.refunds.count - dayBefore.refunds.count).toBe(4);
    expect(dayAfter.netRevenue).toBe(dayAfter.revenue - dayAfter.refunds.amount);
    expect(dayAfter.revenue).toBe(dayBefore.revenue);

    // Danh sách phiếu hoàn: tổng, tỷ lệ trên doanh thu
    const res = await refundsRoute.GET(
      request(`/api/refunds?from=${day}&to=${day}&q=${order.code}`, {
        token: await loginAs("minh", "chuquan123"),
      }),
      noParams,
    );
    const list = (await res.json()) as Awaited<ReturnType<typeof listRefunds>>;
    expect(list.rows).toHaveLength(4);
    expect(list.stats.amount).toBe(sale.total);
    expect(list.stats.rateBp).toBe(Math.round((sale.total * 10000) / list.stats.revenue));
  });

  it("kỳ có hơn 2.000 phiếu hoàn vẫn đếm đủ, cộng đủ, xem thêm không sót, Excel đủ phiếu", async () => {
    const sale = await sell();
    const shift = await prisma.shift.findFirstOrThrow({ where: { id: shiftId } });
    const day = "2025-04-10";
    const count = 2150;
    const start = Date.parse(`${day}T03:00:00Z`);
    await prisma.refund.createMany({
      data: Array.from({ length: count }, (_, i) => ({
        branchId,
        code: `NH-${String(i).padStart(5, "0")}`,
        orderId: sale.orderId,
        shiftId: shift.id,
        businessDay: day,
        methodId: cash,
        kind: "CASH" as const,
        methodName: "Tiền mặt",
        amount: 1000,
        reason: "Thử nhiều phiếu",
        createdBy: actor.userId!,
        // Nhiều phiếu lập cùng một giây
        createdAt: new Date(start + Math.floor(i / 3) * 1000),
      })),
    });
    try {
      const at = (offset: number) => listRefunds(branchId, { from: day, to: day, offset });
      const first = await at(0);
      expect(first.stats).toMatchObject({ count, amount: count * 1000, einvoicePending: 0 });
      expect(first.rows).toHaveLength(100);
      const seen = new Set<string>();
      for (let offset = 0; offset < count; offset += 100)
        for (const r of (await at(offset)).rows) seen.add(r.id);
      expect(seen.size).toBe(count);

      const res = await refundsRoute.GET(
        request(`/api/refunds?from=${day}&to=${day}&export=xlsx`, {
          token: await loginAs("minh", "chuquan123"),
        }),
        noParams,
      );
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await res.arrayBuffer());
      const codes = new Set<unknown>();
      wb.worksheets[0].eachRow((row) => {
        const code = row.getCell(1).value;
        if (String(code).startsWith("NH-")) codes.add(code);
      });
      expect(codes.size).toBe(count);
    } finally {
      await prisma.refund.deleteMany({ where: { code: { startsWith: "NH-" } } });
    }
  });
});
