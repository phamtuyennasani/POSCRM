import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { findSession } from "@/modules/auth/session";
import { actorOf } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { saveProduct } from "@/modules/menu/products";
import { createCategory } from "@/modules/menu/categories";
import { getSettings, updateSettings } from "@/modules/settings/settings";
import { kitchenAction } from "@/modules/kitchen/actions";
import { addItems, openOrder, setWeight, sendToKitchen } from "@/modules/orders/orders";
import { setItemDiscount, setOrderDiscount } from "@/modules/orders/discounts";
import { collectPayment, receiptDoc, type Buyer } from "@/modules/payments/payments";
import { getOrder } from "@/modules/orders/queries";
import { refundBasis } from "@/modules/refunds/refunds";
import { Prisma } from "@/generated/prisma/client";
import { ensurePaymentMethods } from "@/modules/payments/methods";
import { processOnce, retryJob } from "@/modules/queue/queue";
import { MockEInvoiceProvider } from "@/modules/einvoice/mock-provider";
import { lookupTaxCode, setEInvoiceProvider } from "@/modules/einvoice/service";
import {
  einvoiceCounts,
  getEInvoice,
  listEInvoices,
  reissue,
  saveEInvoiceSettings,
} from "@/modules/einvoice/admin";
import { einvoiceAlerts } from "@/modules/system/alerts";
import type { EInvoiceInput } from "@/modules/einvoice/provider";
import type { PrintBlock, PrintDoc } from "@/modules/printing/document";
import * as correctionsRoute from "@/app/api/einvoices/[id]/corrections/route";
import * as listRoute from "@/app/api/einvoices/route";
import {
  ensureOpenShift,
  ensureSeed,
  loginAs,
  noParams,
  paidOrderWithEInvoice,
  params,
  request,
  resetUser,
  userId,
} from "./helpers";

// 2.1 Hóa đơn điện tử (KE-HOACH 5.5 "Quy tắc phát hành"): T2.1–T2.4, T2.13, T2.16.

let actor: ReturnType<typeof actorOf>;
let branchId = "";
let saved: Awaited<ReturnType<typeof getSettings>>;
let cash = "";
const ids: Record<string, string> = {};
const mock = new MockEInvoiceProvider("success");
const vn = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+07:00`);

const texts = (doc: PrintDoc) =>
  doc.blocks.flatMap((b: PrintBlock) =>
    b.type === "text" ? [b.text] : b.type === "qr" ? [`QR ${b.data} | ${b.caption ?? ""}`] : [],
  );

/** Đơn mang về thu đủ qua luồng thật (gọi món, giảm giá, thu tiền) để có việc phát hành tự xếp hàng. */
async function sell(opts: { buyer?: Buyer; discounts?: boolean } = {}) {
  const o = await openOrder(actor, { type: "TAKEAWAY" });
  await addItems(actor, o.id, null, [
    { productId: ids.lau, quantity: 1 },
    { productId: ids.bia, quantity: 6 },
    { productId: ids.ca },
  ]);
  const fish = await prisma.orderItem.findFirstOrThrow({
    where: { orderId: o.id, productId: ids.ca },
  });
  await setWeight(actor, o.id, null, fish.id, "1.35");
  if (opts.discounts) {
    const bia = await prisma.orderItem.findFirstOrThrow({
      where: { orderId: o.id, productId: ids.bia },
    });
    await setItemDiscount(
      actor,
      o.id,
      null,
      bia.id,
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
    buyer: opts.buyer ?? null,
    print: false,
  });
  const inv = await prisma.eInvoice.findUniqueOrThrow({ where: { orderId: o.id } });
  return { orderId: o.id, einvoiceId: inv.id, total: order.total };
}

/** Chạy hàng đợi cho tới khi các việc của các hóa đơn đã cho không còn việc nào tới hạn. */
async function run(rounds = 3) {
  for (let i = 0; i < rounds; i++) await processOnce(100);
}

async function jobOf(einvoiceId: string) {
  return prisma.outboxJob.findUniqueOrThrow({ where: { dedupeKey: `einvoice:${einvoiceId}` } });
}

async function makeDue(einvoiceIds: string[]) {
  await prisma.outboxJob.updateMany({
    where: { dedupeKey: { in: einvoiceIds.map((id) => `einvoice:${id}`) } },
    data: { runAt: new Date(Date.now() - 1000) },
  });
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
    "einvoice.deadline": "same-day",
    "einvoice.warnHours": 3,
    "einvoice.lookupPortal": "",
  });
  setEInvoiceProvider(mock);
  const station = await prisma.station.findFirstOrThrow({ where: { branchId, name: "Bếp nóng" } });
  const cat = await createCategory(actor, {
    name: "HĐĐT món",
    stationId: station.id,
    active: true,
  });
  const mk = async (
    name: string,
    price: number,
    taxRate: string,
    unit = "phần",
    byWeight = false,
  ) =>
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
  ids.lau = await mk("HĐĐT lẩu thái", 333_333, "R8", "nồi");
  ids.bia = await mk("HĐĐT bia lon", 25_000, "R10", "lon");
  ids.ca = await mk("HĐĐT cá chẽm", 450_000, "R8", "kg", true);
  cash = (await ensurePaymentMethods(branchId)).find((m) => m.kind === "CASH")!.id;
  await ensureOpenShift(actor);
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
    "einvoice.deadline": saved["einvoice.deadline"],
    "einvoice.warnHours": saved["einvoice.warnHours"],
    "einvoice.lookupPortal": saved["einvoice.lookupPortal"],
  });
  await prisma.rolePermission.deleteMany({
    where: { permission: P.REFUND, role: { branchId, code: "CASHIER" } },
  });
});

it("T2.13 thu ngân gọi món, bếp báo xong, thu đủ và phát hành thử đúng một hóa đơn", async () => {
  mock.mode = "success";
  const staff = async (name: string, pin: string) => {
    await resetUser(name);
    const token = await loginAs(name, pin);
    return actorOf((await findSession(token))!, {
      deviceName: null,
      ip: null,
      userAgent: null,
      token,
    });
  };
  const cashier = await staff("mai", "1111"),
    cook = await staff("long", "4444");
  const order = await openOrder(cashier, { type: "TAKEAWAY" });
  const { itemIds } = await addItems(cashier, order.id, null, [{ productId: ids.lau }]);
  await sendToKitchen(cashier, order.id, null);
  await kitchenAction(cook, { action: "ready", itemIds });
  const before = await getOrder(branchId, order.id);
  expect(before.items[0].status).toBe("READY");
  expect(await prisma.eInvoice.count({ where: { orderId: order.id } })).toBe(0);
  await collectPayment(cashier, order.id, null, {
    methodId: cash,
    amount: before.totals.total,
    print: false,
    openDrawer: false,
  });
  await run();
  const invoice = await prisma.eInvoice.findUniqueOrThrow({ where: { orderId: order.id } });
  expect(invoice.status).toBe("ISSUED");
  expect(mock.created.get(invoice.id)).toBe(1);
  expect(
    await prisma.payment.count({
      where: { orderId: order.id, amount: before.totals.total, voidedAt: null },
    }),
  ).toBe(1);
  await run();
  expect(mock.created.get(invoice.id)).toBe(1);
});

describe("T2.1 dữ liệu gửi đi khớp từng dòng và tổng tiền của đơn", () => {
  it("giữ tiền in lại, căn cứ hoàn và hóa đơn chờ gửi khi đổi thuế và làm tròn", async () => {
    mock.mode = "success";
    const sale = await sell({ discounts: true });
    const before = await getOrder(branchId, sale.orderId);
    const basis = await refundBasis(branchId, sale.orderId);
    const bill = await receiptDoc(branchId, sale.orderId, true);
    try {
      await updateSettings(actor, { "tax.pricesIncludeTax": false, "rounding.step": 0 });
      expect((await getOrder(branchId, sale.orderId)).totals).toEqual(before.totals);
      expect((await refundBasis(branchId, sale.orderId)).lines).toEqual(basis.lines);
      expect(await receiptDoc(branchId, sale.orderId, true)).toEqual(bill);
      await updateSettings(actor, { "tax.method": "DIRECT" });
      await run();
      const inv = await prisma.eInvoice.findUniqueOrThrow({ where: { id: sale.einvoiceId } });
      expect(inv.status).toBe("ISSUED");
      expect(inv.payload).toMatchObject({
        total: sale.total,
        totalTax: before.totals.taxTotal,
        invoiceType: "VAT",
        pricesIncludeTax: true,
      });
      // Đơn đã bán trước lần nâng cấp chưa có bản chụp, vẫn giữ đúng tiền và cách tính cũ.
      await prisma.order.update({
        where: { id: sale.orderId },
        data: { pricingSnapshot: Prisma.DbNull },
      });
      expect((await getOrder(branchId, sale.orderId)).totals).toEqual(before.totals);
    } finally {
      await updateSettings(actor, {
        "tax.method": "DEDUCTION",
        "tax.pricesIncludeTax": true,
        "rounding.step": 1000,
      });
    }
  });

  it("thu đủ thì tự phát hành; dữ liệu gửi đi khớp đơn; hóa đơn in mã tra cứu", async () => {
    mock.mode = "success";
    const sale = await sell({ discounts: true });
    ids.issued = sale.einvoiceId;
    // Chưa chạy hàng đợi: in ra "đang phát hành"
    let doc = await receiptDoc(branchId, sale.orderId, false);
    expect(texts(doc)).toContain("Hóa đơn điện tử đang phát hành");

    await run();
    const inv = await prisma.eInvoice.findUniqueOrThrow({ where: { id: sale.einvoiceId } });
    expect(inv.status).toBe("ISSUED");
    expect(inv.symbol).toMatch(/^C26/);
    expect(inv.number).toMatch(/^\d{8}$/);
    expect(inv.lookupCode).toMatch(/^TC/);
    expect(inv.attempts).toBe(1);

    const p = inv.payload as unknown as EInvoiceInput;
    expect(p.total).toBe(sale.total);
    expect(p.invoiceType).toBe("VAT");
    expect(p.lines.reduce((s, l) => s + l.amountBeforeTax + l.vatAmount, 0)).toBe(sale.total);
    expect(p.totalBeforeTax + p.totalTax).toBe(sale.total);
    expect(p.seller.taxCode).toBe("0101234567");
    expect(p.buyer).toBeNull();
    const item = (name: string) => p.lines.find((l) => l.name === name)!;
    expect(item("HĐĐT lẩu thái")).toMatchObject({ kind: "item", quantity: 1, vatRate: 8 });
    expect(item("HĐĐT bia lon")).toMatchObject({
      kind: "item",
      quantity: 6,
      unitPrice: 25_000,
      discount: 15_000,
      amount: 135_000,
      vatRate: 10,
    });
    expect(item("HĐĐT cá chẽm")).toMatchObject({ quantity: 1.35, amount: 607_500 });
    // Giảm giá cả đơn: dòng âm cho mức 8% và mức 10%
    const disc = p.lines.filter((l) => l.kind === "discount");
    expect(disc.map((d) => d.vatRate).sort()).toEqual([10, 8]);
    expect(disc.every((d) => d.amount < 0)).toBe(true);
    // Thuế mỗi mức khớp bảng tổng hợp
    for (const t of p.taxBreakdown) {
      const lines = p.lines.filter((l) => l.vatRate === t.vatRate);
      expect(lines.reduce((s, l) => s + l.vatAmount, 0)).toBe(t.vatAmount);
      expect(lines.reduce((s, l) => s + l.amountBeforeTax, 0)).toBe(t.amountBeforeTax);
    }

    // In lại sau khi phát hành: có mã tra cứu; có trang tra cứu thì in mã QR
    doc = await receiptDoc(branchId, sale.orderId, true);
    expect(texts(doc)).toContain(`Mã tra cứu hóa đơn điện tử: ${inv.lookupCode}`);
    await updateSettings(actor, { "einvoice.lookupPortal": "https://tracuu.example.vn" });
    doc = await receiptDoc(branchId, sale.orderId, true);
    expect(texts(doc)).toContain(
      `QR https://tracuu.example.vn | Tra cứu hóa đơn điện tử: ${inv.lookupCode}`,
    );
    await updateSettings(actor, { "einvoice.lookupPortal": "" });
  });

  it("chưa bật phát hành: hóa đơn giữ chờ gửi, không có việc gửi đi, không báo hạn", async () => {
    await updateSettings(actor, { "einvoice.provider": "off" });
    const sale = await sell();
    expect(
      await prisma.outboxJob.findUnique({ where: { dedupeKey: `einvoice:${sale.einvoiceId}` } }),
    ).toBeNull();
    expect(await einvoiceAlerts(branchId)).toEqual([]);
    const doc = await receiptDoc(branchId, sale.orderId, false);
    expect(texts(doc)).not.toContain("Hóa đơn điện tử đang phát hành");

    // Bật lại: gửi ngay mọi hóa đơn đang chờ
    const r = await saveEInvoiceSettings(actor, {
      provider: "mock",
      mockMode: "success",
      deadline: "same-day",
      warnHours: 3,
      lookupPortal: "",
    });
    expect(r.sent).toBeGreaterThanOrEqual(1);
    await makeDue([sale.einvoiceId]);
    await run();
    const inv = await prisma.eInvoice.findUniqueOrThrow({ where: { id: sale.einvoiceId } });
    expect(inv.status).toBe("ISSUED");
  });
});

describe("T2.2 mất kết nối 10 lần liên tiếp rồi có lại", () => {
  it("mỗi đơn đúng một hóa đơn, không trùng, không sót; nhật ký mất kết nối", async () => {
    mock.mode = "network-error";
    // Hóa đơn chờ gửi của bài khác (bật lại hóa đơn điện tử thì được đưa vào hàng đợi) không tính vào
    // số lần lỗi của đợt mất mạng này
    await prisma.outboxJob.deleteMany({ where: { status: { in: ["PENDING", "RETRYING"] } } });
    await prisma.connectionOutage.updateMany({
      where: { branchId, endedAt: null },
      data: { endedAt: new Date() },
    });
    const sales = [await sell(), await sell(), await sell()];
    const einvoiceIds = sales.map((s) => s.einvoiceId);
    for (let i = 0; i < 10; i++) {
      await makeDue(einvoiceIds);
      await processOnce(100);
    }
    for (const id of einvoiceIds) {
      const j = await jobOf(id);
      expect(j.status).toBe("RETRYING");
      expect(j.attempts).toBe(10);
      const inv = await prisma.eInvoice.findUniqueOrThrow({ where: { id } });
      expect(inv).toMatchObject({ status: "PENDING", errorKind: "network", attempts: 10 });
    }
    // Bán hàng không bị chặn trong lúc mất mạng; nhật ký ghi một đợt với 30 lần gửi lỗi
    const open = await prisma.connectionOutage.findFirstOrThrow({
      where: { branchId, service: "einvoice", endedAt: null },
    });
    expect(open.failures).toBe(30);
    expect(open.lastError).toContain("mất internet");
    expect((await einvoiceAlerts(branchId)).map((a) => a.key)).toContain("einvoice.outage");

    // Có mạng lại: lần gửi đầu thành công thì các hóa đơn khác được gửi ngay, không chờ hết giờ
    mock.mode = "success";
    await makeDue([einvoiceIds[0]]);
    await processOnce(100);
    const others = await Promise.all(einvoiceIds.slice(1).map(jobOf));
    expect(others.every((j) => j.runAt.getTime() <= Date.now())).toBe(true);
    await run();
    const issued = await prisma.eInvoice.findMany({ where: { id: { in: einvoiceIds } } });
    expect(issued.every((e) => e.status === "ISSUED")).toBe(true);
    expect(new Set(issued.map((e) => e.number)).size).toBe(3);
    for (const id of einvoiceIds) expect(mock.created.get(id)).toBe(1);
    for (const s of sales)
      expect(await prisma.eInvoice.count({ where: { orderId: s.orderId } })).toBe(1);
    const closed = await prisma.connectionOutage.findUniqueOrThrow({ where: { id: open.id } });
    expect(closed.endedAt).not.toBeNull();
    expect((await einvoiceAlerts(branchId)).map((a) => a.key)).not.toContain("einvoice.outage");
  });

  it("nhà cung cấp đã lập nhưng mất phản hồi: gửi lại không ra hóa đơn thứ hai", async () => {
    mock.mode = "success";
    let lose = true;
    const original = mock.issue.bind(mock);
    mock.issue = async (input) => {
      const r = await original(input);
      if (lose) {
        lose = false;
        throw new Error("Hết thời gian chờ phản hồi");
      }
      return r;
    };
    try {
      const sale = await sell();
      await run(1);
      expect((await jobOf(sale.einvoiceId)).status).toBe("RETRYING");
      await makeDue([sale.einvoiceId]);
      await run();
      const inv = await prisma.eInvoice.findUniqueOrThrow({ where: { id: sale.einvoiceId } });
      expect(inv.status).toBe("ISSUED");
      expect(mock.created.get(sale.einvoiceId)).toBe(1);
      // Đã phát hành thì không phát hành lại được nữa
      await expect(reissue(actor, { ids: [sale.einvoiceId] })).rejects.toThrow(/đã phát hành/);
    } finally {
      mock.issue = original;
    }
  });
});

describe("T2.3 lỗi dữ liệu từ nhà cung cấp", () => {
  it("dừng thử lại, hiện trong danh sách lỗi; sửa người mua rồi phát hành lại", async () => {
    mock.mode = "success";
    const sale = await sell({
      buyer: {
        taxCode: "0001234567",
        company: "Công ty Gõ Nhầm",
        address: "",
        email: "",
        buyerName: "",
      },
    });
    await run();
    let inv = await prisma.eInvoice.findUniqueOrThrow({ where: { id: sale.einvoiceId } });
    expect(inv).toMatchObject({ status: "FAILED", errorKind: "data" });
    expect(inv.error).toContain("0001234567");
    const job = await jobOf(sale.einvoiceId);
    expect(job.status).toBe("FAILED");
    expect(job.attempts).toBe(1);
    await run();
    expect((await jobOf(sale.einvoiceId)).attempts).toBe(1); // không tự thử lại

    const failed = await listEInvoices(branchId, { status: "failed" });
    expect(failed.rows.map((r) => r.id)).toContain(sale.einvoiceId);
    expect(failed.stats.failed).toBeGreaterThanOrEqual(1);
    expect((await einvoiceAlerts(branchId)).map((a) => a.key)).toContain("einvoice.failed");

    // Tra cứu mã số thuế qua nhà cung cấp
    expect(await lookupTaxCode(branchId, "0001234567")).toMatchObject({ found: false });
    const found = await lookupTaxCode(branchId, "0312345678");
    expect(found).toMatchObject({ found: true });

    await reissue(actor, {
      ids: [sale.einvoiceId],
      buyer: {
        taxCode: "0312345678",
        company: "Công ty thử nghiệm MST 0312345678",
        address: "Số 1 đường Thử Nghiệm",
        email: "",
        buyerName: "",
      },
    });
    await run();
    inv = await prisma.eInvoice.findUniqueOrThrow({ where: { id: sale.einvoiceId } });
    expect(inv).toMatchObject({
      status: "ISSUED",
      buyerTaxCode: "0312345678",
      error: null,
      errorKind: null,
    });
    expect((inv.payload as unknown as EInvoiceInput).buyer?.taxCode).toBe("0312345678");
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: "einvoice.reissue", entityId: sale.einvoiceId },
    });
    expect(JSON.stringify(log.after)).toContain("0312345678");
  });

  it("thiếu mã số thuế của quán: lỗi dữ liệu; khai báo xong phát hành lại hàng loạt", async () => {
    await updateSettings(actor, { "store.taxCode": "" });
    const sales = [await sell(), await sell()];
    await run();
    const bad = await prisma.eInvoice.findMany({
      where: { id: { in: sales.map((s) => s.einvoiceId) } },
    });
    expect(bad.every((e) => e.status === "FAILED" && e.error?.includes("mã số thuế"))).toBe(true);
    await updateSettings(actor, { "store.taxCode": "0101234567" });
    const r = await reissue(actor, { ids: sales.map((s) => s.einvoiceId) });
    expect(r.count).toBe(2);
    await run();
    const ok = await prisma.eInvoice.findMany({
      where: { id: { in: sales.map((s) => s.einvoiceId) } },
    });
    expect(ok.every((e) => e.status === "ISSUED")).toBe(true);
  });
});

describe("T2.4 cảnh báo quá hạn bật đúng theo thời hạn cài đặt", () => {
  it("trong ngày lập, ngày làm việc tiếp theo, số giờ báo trước", async () => {
    const DAY = "2026-12-15"; // thứ Ba
    const at = (day: string, hhmm: string) => vn(day, hhmm);
    const checks: [string, string][] = [
      [DAY, "20:30"],
      [DAY, "21:30"],
      ["2026-12-16", "00:30"],
      ["2026-12-16", "21:30"],
      ["2026-12-17", "00:30"],
    ];
    const before = new Map<string, Awaited<ReturnType<typeof einvoiceCounts>>>();
    const snapshot = async () => {
      for (const [d, t] of checks)
        before.set(`${d} ${t}`, await einvoiceCounts(branchId, at(d, t)));
    };
    const delta = async (d: string, t: string) => {
      const now = await einvoiceCounts(branchId, at(d, t));
      const b = before.get(`${d} ${t}`)!;
      return { soon: now.soon - b.soon, overdue: now.overdue - b.overdue };
    };

    await updateSettings(actor, { "einvoice.deadline": "same-day", "einvoice.warnHours": 3 });
    await snapshot();
    const inv = await paidOrderWithEInvoice(branchId, `HDDT-HAN-${Date.now()}`, {
      completedAt: at(DAY, "20:00"),
    });
    expect(await delta(DAY, "20:30")).toEqual({ soon: 0, overdue: 0 }); // còn 3 giờ 29 phút
    expect(await delta(DAY, "21:30")).toEqual({ soon: 1, overdue: 0 }); // còn 2 giờ 29 phút
    expect(await delta("2026-12-16", "00:30")).toEqual({ soon: 0, overdue: 1 });
    const row = (await listEInvoices(branchId, {}, at("2026-12-16", "00:30"))).rows.find(
      (r) => r.id === inv.id,
    )!;
    expect(row.deadline).toMatchObject({ state: "overdue", text: "quá hạn 30 phút" });
    expect((await einvoiceAlerts(branchId, at("2026-12-16", "00:30"))).map((a) => a.key)).toContain(
      "einvoice.overdue",
    );

    // Báo trước 4 giờ: 20:30 đã là sắp quá hạn
    await updateSettings(actor, { "einvoice.warnHours": 4 });
    await prisma.eInvoice.update({ where: { id: inv.id }, data: { status: "ISSUED" } });
    await snapshot();
    await prisma.eInvoice.update({ where: { id: inv.id }, data: { status: "PENDING" } });
    expect(await delta(DAY, "20:30")).toEqual({ soon: 1, overdue: 0 });

    // Ngày làm việc tiếp theo: hạn hết thứ Tư 16/12
    await updateSettings(actor, {
      "einvoice.deadline": "next-working-day",
      "einvoice.warnHours": 3,
    });
    await prisma.eInvoice.update({ where: { id: inv.id }, data: { status: "ISSUED" } });
    await snapshot();
    await prisma.eInvoice.update({ where: { id: inv.id }, data: { status: "PENDING" } });
    expect(await delta("2026-12-16", "00:30")).toEqual({ soon: 0, overdue: 0 });
    expect(await delta("2026-12-16", "21:30")).toEqual({ soon: 1, overdue: 0 });
    expect(await delta("2026-12-17", "00:30")).toEqual({ soon: 0, overdue: 1 });

    // Đã phát hành thì không còn tính hạn
    await prisma.eInvoice.update({ where: { id: inv.id }, data: { status: "ISSUED" } });
    expect(await delta("2026-12-17", "00:30")).toEqual({ soon: 0, overdue: 0 });
    await updateSettings(actor, { "einvoice.deadline": "same-day" });
  });

  it("chỉ người xem được báo cáo cả quán mới mở được danh sách", async () => {
    const cashier = await loginAs("mai", "1111");
    const res = await listRoute.GET(request("/api/einvoices", { token: cashier }), noParams);
    expect(res.status).toBe(403);
    const owner = await loginAs("minh", "chuquan123");
    const ok = await listRoute.GET(
      request("/api/einvoices?status=issued", { token: owner }),
      noParams,
    );
    expect(ok.status).toBe(200);
  });
});

describe("T2.16 thay thế, điều chỉnh, hủy hóa đơn đã phát hành", () => {
  const buyer = {
    taxCode: "0312345678",
    company: "Công ty Đúng Tên",
    address: "Số 2 đường Đúng",
    email: "",
    buyerName: "",
  };
  const url = (id: string) => `/api/einvoices/${id}/corrections`;
  const approval = async () => ({
    "x-approval": JSON.stringify({ userId: await userId("hoa"), pin: "2222" }),
  });

  it("cần quyền và lý do; gửi nhà cung cấp đúng một lần; hóa đơn gốc đổi trạng thái", async () => {
    mock.mode = "success";
    const sale = await sell();
    await run();
    const id = sale.einvoiceId;
    const original = await prisma.eInvoice.findUniqueOrThrow({ where: { id } });
    expect(original.status).toBe("ISSUED");

    // Thu ngân không có quyền hoàn tiền: không làm được
    let cashier = await loginAs("mai", "1111");
    let res = await correctionsRoute.POST(
      request(url(id), { token: cashier, body: { kind: "REPLACE", reason: "Sai tên", buyer } }),
      params({ id }),
    );
    expect(res.status).toBe(403);

    // Vai trò thu ngân được "cần PIN quản lý": phải có PIN, phải có lý do
    const role = await prisma.role.findFirstOrThrow({ where: { branchId, code: "CASHIER" } });
    await prisma.rolePermission.create({
      data: { roleId: role.id, permission: P.REFUND, scope: "APPROVAL" },
    });
    cashier = await loginAs("mai", "1111");
    res = await correctionsRoute.POST(
      request(url(id), { token: cashier, body: { kind: "REPLACE", reason: "Sai tên", buyer } }),
      params({ id }),
    );
    expect((await res.json()).error.code).toBe("APPROVAL_REQUIRED");
    res = await correctionsRoute.POST(
      request(url(id), {
        token: cashier,
        body: { kind: "REPLACE", reason: "", buyer },
        headers: await approval(),
      }),
      params({ id }),
    );
    expect(res.status).toBe(400);
    res = await correctionsRoute.POST(
      request(url(id), {
        token: cashier,
        body: { kind: "REPLACE", reason: "Khách báo sai tên công ty", buyer },
        headers: await approval(),
      }),
      params({ id }),
    );
    expect(res.status).toBe(200);
    const { id: correctionId } = (await res.json()) as { id: string };
    // Đang có yêu cầu chờ gửi thì không tạo thêm
    res = await correctionsRoute.POST(
      request(url(id), {
        token: cashier,
        body: { kind: "CANCEL", reason: "Bấm nhầm" },
        headers: await approval(),
      }),
      params({ id }),
    );
    expect(res.status).toBe(409);

    await run();
    const c = await prisma.eInvoiceCorrection.findUniqueOrThrow({ where: { id: correctionId } });
    expect(c).toMatchObject({ kind: "REPLACE", status: "ISSUED", approvedBy: await userId("hoa") });
    expect(c.number).not.toBe(original.number);
    expect(mock.created.get(correctionId)).toBe(1);
    expect((c.payload as unknown as EInvoiceInput).buyer?.company).toBe("Công ty Đúng Tên");
    expect((await prisma.eInvoice.findUniqueOrThrow({ where: { id } })).status).toBe("REPLACED");
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: "einvoice.correct", entityId: id },
    });
    expect(log.reason).toBe("Khách báo sai tên công ty");
    expect(log.approvedById).toBe(await userId("hoa"));

    // Chạy lại việc đã xong: không gửi nhà cung cấp lần nữa
    const job = await prisma.outboxJob.findUniqueOrThrow({
      where: { dedupeKey: `einvoice-correct:${correctionId}` },
    });
    await retryJob(job.id);
    await run();
    expect(mock.created.get(correctionId)).toBe(1);

    // In lại hóa đơn: in mã tra cứu của hóa đơn thay thế
    const doc = await receiptDoc(branchId, sale.orderId, true);
    expect(texts(doc)).toContain(`Mã tra cứu hóa đơn điện tử: ${c.lookupCode}`);

    // Hóa đơn đã thay thế không sửa được nữa
    const manager = await loginAs("hoa", "2222");
    res = await correctionsRoute.POST(
      request(url(id), { token: manager, body: { kind: "ADJUST", reason: "Thử lại", buyer } }),
      params({ id }),
    );
    expect(res.status).toBe(422);
    const detail = await getEInvoice(branchId, id);
    expect(detail.corrections).toHaveLength(1);
    expect(detail.corrections[0]).toMatchObject({ kindLabel: "Thay thế", approvedBy: "Hòa" });
  });

  it("điều chỉnh thông tin rồi hủy: chỉ hủy hóa đơn chưa điều chỉnh", async () => {
    mock.mode = "success";
    const a = await sell();
    const b = await sell();
    await run();
    const manager = await loginAs("hoa", "2222");
    let res = await correctionsRoute.POST(
      request(url(a.einvoiceId), {
        token: manager,
        body: { kind: "ADJUST", reason: "Bổ sung địa chỉ", buyer },
      }),
      params({ id: a.einvoiceId }),
    );
    expect(res.status).toBe(200);
    await run();
    expect((await prisma.eInvoice.findUniqueOrThrow({ where: { id: a.einvoiceId } })).status).toBe(
      "ADJUSTED",
    );
    res = await correctionsRoute.POST(
      request(url(a.einvoiceId), { token: manager, body: { kind: "CANCEL", reason: "Hủy" } }),
      params({ id: a.einvoiceId }),
    );
    expect(res.status).toBe(422);

    const issuedB = await prisma.eInvoice.findUniqueOrThrow({ where: { id: b.einvoiceId } });
    res = await correctionsRoute.POST(
      request(url(b.einvoiceId), {
        token: manager,
        body: { kind: "CANCEL", reason: "Khách trả lại toàn bộ" },
      }),
      params({ id: b.einvoiceId }),
    );
    expect(res.status).toBe(200);
    await run();
    expect((await prisma.eInvoice.findUniqueOrThrow({ where: { id: b.einvoiceId } })).status).toBe(
      "CANCELLED",
    );
    expect(mock.cancelled.has(issuedB.providerInvoiceId!)).toBe(true);
    // Hóa đơn đã hủy: hóa đơn giấy không in mã tra cứu nữa
    const doc = await receiptDoc(branchId, b.orderId, true);
    expect(texts(doc).some((t) => t.includes("Mã tra cứu"))).toBe(false);
  });
});
