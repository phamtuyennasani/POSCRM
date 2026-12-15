import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { findSession } from "@/modules/auth/session";
import { actorOf } from "@/server/auth";
import { saveProduct } from "@/modules/menu/products";
import { createCategory } from "@/modules/menu/categories";
import { saveArea, bulkCreateTables } from "@/modules/tables/tables";
import { updateSettings, getSettings } from "@/modules/settings/settings";
import { addItems, openOrder, sendToKitchen, updateItem } from "@/modules/orders/orders";
import { changeOrderType, mergeOrders, moveTable, splitOrder } from "@/modules/orders/table-ops";
import {
  setItemDiscount,
  setItemPrice,
  setOrderDiscount,
  setOrderSurcharge,
} from "@/modules/orders/discounts";
import { deleteSurcharge, saveSurcharge } from "@/modules/orders/surcharges";
import { getOrder } from "@/modules/orders/queries";
import { billDataFromView } from "@/modules/orders/bill";
import { billDoc } from "@/modules/printing/docs";
import { TEMPLATE_DEFAULTS } from "@/modules/printing/templates";
import { priceOrder } from "@/modules/orders/pricing";
import * as itemDiscountRoute from "@/app/api/orders/[id]/items/[itemId]/discount/route";
import * as orderDiscountRoute from "@/app/api/orders/[id]/discount/route";
import * as priceRoute from "@/app/api/orders/[id]/items/[itemId]/price/route";
import { ensureSeed, loginAs, params, request, resetUser, userId } from "./helpers";

// 1B.2 giảm giá, thu khác, thuế (KE-HOACH 5.3, 5.6, 5.7): T1B.6 đến T1B.8, T1B.19, T1B.20 và quy tắc đi kèm.

let actor: ReturnType<typeof actorOf>;
const ids: Record<string, string> = {};
let tables: string[] = [];
let vipTables: string[] = [];
let used = 0;
let usedVip = 0;
const surchargeIds: string[] = [];
let saved: Awaited<ReturnType<typeof getSettings>>;

const freeTable = () => tables[used++];

async function newOrder(tableId = freeTable(), guestCount = 2) {
  return openOrder(actor, { type: "DINE_IN", tableIds: [tableId], guestCount });
}

async function row(orderId: string) {
  return prisma.order.findUniqueOrThrow({ where: { id: orderId } });
}

async function lineOf(orderId: string, productId: string) {
  return prisma.orderItem.findFirstOrThrow({ where: { orderId, productId, parentId: null } });
}

beforeAll(async () => {
  await ensureSeed();
  for (const u of ["mai", "hoa", "tuan"]) await resetUser(u);
  const s = (await findSession(await loginAs("minh", "chuquan123")))!;
  actor = actorOf(s, { deviceName: null, ip: null, userAgent: null, token: null });
  saved = await getSettings(actor.branchId);
  const station = await prisma.station.findFirstOrThrow({
    where: { branchId: actor.branchId, name: "Bếp nóng" },
  });
  const cat = await createCategory(actor, { name: "GG món", stationId: station.id, active: true });
  const mk = async (name: string, price: number, extra: object = {}) =>
    (
      await saveProduct(actor, null, {
        name,
        categoryId: cat.id,
        price,
        unit: "phần",
        kind: "NORMAL",
        taxRate: "DEFAULT",
        active: true,
        ...extra,
      } as never)
    ).id;
  ids.beef = await mk("GG bò lúc lắc", 165000);
  ids.rice = await mk("GG cơm chiên", 95000);
  ids.beer = await mk("GG bia", 25000, { alcoholTobacco: true });
  const area = await saveArea(actor, null, { name: "GG khu thường", active: true });
  const vip = await saveArea(actor, null, { name: "GG phòng VIP", active: true });
  ids.area = area.id;
  ids.vip = vip.id;
  await bulkCreateTables(actor, { areaId: area.id, prefix: "GG", start: 1, count: 40, seats: 4 });
  await bulkCreateTables(actor, { areaId: vip.id, prefix: "GV", start: 1, count: 10, seats: 8 });
  const list = async (areaId: string) =>
    (await prisma.diningTable.findMany({ where: { areaId }, orderBy: { sortOrder: "asc" } })).map(
      (t) => t.id,
    );
  tables = await list(area.id);
  vipTables = await list(vip.id);
});

afterAll(async () => {
  // Trả cài đặt và khoản thu khác về như cũ để các bài kiểm thử sau không bị ảnh hưởng
  for (const id of surchargeIds) await deleteSurcharge(actor, id).catch(() => null);
  await updateSettings(actor, {
    "rounding.step": saved["rounding.step"],
    "discount.itemPercent": saved["discount.itemPercent"],
    "discount.orderPercent": saved["discount.orderPercent"],
    "discount.orderAmount": saved["discount.orderAmount"],
    "tax.switchDay": saved["tax.switchDay"],
    "tax.pricesIncludeTax": saved["tax.pricesIncludeTax"],
    "tax.method": saved["tax.method"],
  });
  await prisma.outboxJob.deleteMany({
    where: { type: "print", status: "PENDING", dedupeKey: { startsWith: "kt:" } },
  });
});

describe("1B.2.2 giảm giá từng món, sửa giá", () => {
  it("giảm theo % tính lại khi đổi số lượng; theo số tiền không vượt thành tiền; bỏ giảm giá", async () => {
    const o = await newOrder();
    await addItems(actor, o.id, null, [{ productId: ids.beef, quantity: 2 }]);
    const line = await lineOf(o.id, ids.beef);
    await setItemDiscount(
      actor,
      o.id,
      null,
      line.id,
      {
        type: "PERCENT",
        value: 1000,
        reason: "Khách quen",
      },
      null,
    );
    expect((await row(o.id)).itemsTotal).toBe(330000 - 33000);
    await updateItem(actor, o.id, null, line.id, { quantity: 3 });
    expect((await lineOf(o.id, ids.beef)).discount).toBe(49500);
    expect((await row(o.id)).itemsTotal).toBe(495000 - 49500);

    await expect(
      setItemDiscount(
        actor,
        o.id,
        null,
        line.id,
        { type: "AMOUNT", value: 600000, reason: "x" },
        null,
      ),
    ).rejects.toThrow(/nhiều hơn thành tiền/);
    await setItemDiscount(
      actor,
      o.id,
      null,
      line.id,
      { type: "AMOUNT", value: 20000, reason: "Món ra chậm" },
      null,
    );
    expect((await row(o.id)).itemsTotal).toBe(495000 - 20000);
    const view = await getOrder(actor.branchId, o.id);
    expect(view.items[0]).toMatchObject({
      discount: 20000,
      discountRate: null,
      discountReason: "Món ra chậm",
    });

    await setItemDiscount(actor, o.id, null, line.id, { type: "AMOUNT", value: 0 }, null);
    expect((await row(o.id)).itemsTotal).toBe(495000);
    await expect(
      setItemDiscount(actor, o.id, null, line.id, { type: "PERCENT", value: 500 }, null),
    ).rejects.toThrow(/lý do/);
  });

  it("sửa giá giữ giá gốc; sửa về đúng giá gốc là bỏ sửa giá; sửa sang giá khác phải có lý do", async () => {
    const o = await newOrder();
    await addItems(actor, o.id, null, [{ productId: ids.rice }]);
    const line = await lineOf(o.id, ids.rice);
    await setItemPrice(
      actor,
      o.id,
      null,
      line.id,
      { unitPrice: 80000, reason: "Theo thỏa thuận" },
      null,
    );
    let l = await lineOf(o.id, ids.rice);
    expect(l).toMatchObject({
      unitPrice: 80000,
      originalPrice: 95000,
      priceReason: "Theo thỏa thuận",
    });
    expect((await row(o.id)).itemsTotal).toBe(80000);
    await setItemPrice(actor, o.id, null, line.id, { unitPrice: 95000 }, null);
    l = await lineOf(o.id, ids.rice);
    expect(l).toMatchObject({ unitPrice: 95000, originalPrice: null, priceReason: null });
    await expect(
      setItemPrice(actor, o.id, null, line.id, { unitPrice: 70000 }, null),
    ).rejects.toThrow(/lý do/);
  });
});

describe("1B.2.3 giảm giá cả đơn", () => {
  it("theo % và số tiền, không vượt tiền hàng, bỏ giảm giá", async () => {
    const o = await newOrder();
    await addItems(actor, o.id, null, [{ productId: ids.beef }, { productId: ids.rice }]);
    await setOrderDiscount(
      actor,
      o.id,
      null,
      { type: "PERCENT", value: 1000, reason: "Sinh nhật" },
      null,
    );
    let r = await row(o.id);
    expect(r.orderDiscount).toBe(26000);
    expect(r.total).toBe(260000 - 26000);
    const d = await prisma.orderDiscount.findUniqueOrThrow({ where: { orderId: o.id } });
    expect(d).toMatchObject({ type: "PERCENT", value: 1000, amount: 26000, reason: "Sinh nhật" });

    await expect(
      setOrderDiscount(actor, o.id, null, { type: "AMOUNT", value: 300000, reason: "x" }, null),
    ).rejects.toThrow(/nhiều hơn tiền hàng/);
    await setOrderDiscount(
      actor,
      o.id,
      null,
      { type: "AMOUNT", value: 50000, reason: "Khách quen" },
      null,
    );
    expect((await row(o.id)).orderDiscount).toBe(50000);
    await setOrderDiscount(actor, o.id, null, { type: "AMOUNT", value: 0 }, null);
    r = await row(o.id);
    expect(r.orderDiscount).toBe(0);
    expect(await prisma.orderDiscount.count({ where: { orderId: o.id } })).toBe(0);
  });
});

describe("T1B.8 giảm giá vượt quyền cần PIN quản lý", () => {
  it("thu ngân: ngoài hạn mức bị từ chối nếu không có PIN; trong hạn mức làm ngay; phục vụ không được giảm", async () => {
    const cashier = await loginAs("mai", "1111");
    const waiter = await loginAs("tuan", "3333");
    const o = await newOrder();
    await addItems(actor, o.id, null, [{ productId: ids.beef }]);
    const line = await lineOf(o.id, ids.beef);
    const call = (token: string, body: object, headers?: Record<string, string>) =>
      orderDiscountRoute.POST(
        request(`/api/orders/${o.id}/discount`, { token, body, headers }),
        params({ id: o.id }),
      );

    // Hạn mức mặc định 0: mọi lần giảm của thu ngân đều cần PIN
    const denied = await call(cashier, { type: "PERCENT", value: 500, reason: "Khách quen" });
    expect(denied.status).toBe(403);
    expect(((await denied.json()) as { error: { code: string } }).error.code).toBe(
      "APPROVAL_REQUIRED",
    );
    expect((await row(o.id)).orderDiscount).toBe(0);

    const approval = { "x-approval": JSON.stringify({ userId: await userId("hoa"), pin: "2222" }) };
    const ok = await call(cashier, { type: "PERCENT", value: 500, reason: "Khách quen" }, approval);
    expect(ok.status).toBe(200);
    const d = await prisma.orderDiscount.findUniqueOrThrow({ where: { orderId: o.id } });
    expect(d.approvedBy).toBe(await userId("hoa"));

    // Hạn mức 10%: 10% làm ngay, 15% cần PIN; bỏ giảm giá không cần PIN
    await updateSettings(actor, { "discount.orderPercent": 10, "discount.itemPercent": 10 });
    expect(
      (await call(cashier, { type: "PERCENT", value: 1000, reason: "Khách quen" })).status,
    ).toBe(200);
    expect(
      (await prisma.orderDiscount.findUniqueOrThrow({ where: { orderId: o.id } })).approvedBy,
    ).toBeNull();
    expect(
      (await call(cashier, { type: "PERCENT", value: 1500, reason: "Khách quen" })).status,
    ).toBe(403);
    expect((await call(cashier, { type: "AMOUNT", value: 0 })).status).toBe(200);

    const item = await itemDiscountRoute.POST(
      request(`/api/orders/${o.id}/items/${line.id}/discount`, {
        token: cashier,
        body: { type: "PERCENT", value: 2000, reason: "Món ra chậm" },
      }),
      params({ id: o.id, itemId: line.id }),
    );
    expect(item.status).toBe(403);
    const byWaiter = await call(waiter, { type: "PERCENT", value: 500, reason: "Khách quen" });
    expect(byWaiter.status).toBe(403);
    expect(((await byWaiter.json()) as { error: { code: string } }).error.code).toBe("FORBIDDEN");

    // Sửa giá: thu ngân cần PIN, quản lý làm ngay
    const price = await priceRoute.POST(
      request(`/api/orders/${o.id}/items/${line.id}/price`, {
        token: cashier,
        body: { unitPrice: 150000, reason: "Theo thỏa thuận" },
      }),
      params({ id: o.id, itemId: line.id }),
    );
    expect(price.status).toBe(403);
    const manager = await loginAs("hoa", "2222");
    const price2 = await priceRoute.POST(
      request(`/api/orders/${o.id}/items/${line.id}/price`, {
        token: manager,
        body: { unitPrice: 150000, reason: "Theo thỏa thuận" },
      }),
      params({ id: o.id, itemId: line.id }),
    );
    expect(price2.status).toBe(200);
    await updateSettings(actor, { "discount.orderPercent": 0, "discount.itemPercent": 0 });
  });
});

describe("1B.2.4 thu khác", () => {
  it("tự áp theo loại đơn và khu vực; đổi loại, đổi bàn thì áp lại; thu ngân tắt thì giữ tắt", async () => {
    const fee = await saveSurcharge(actor, null, {
      name: "GG phí phục vụ VIP",
      type: "PERCENT",
      value: 500,
      taxRate: "DEFAULT",
      autoApply: true,
      orderTypes: ["DINE_IN"],
      areaIds: [ids.vip],
      active: true,
    });
    surchargeIds.push(fee.id);
    const pack = await saveSurcharge(actor, null, {
      name: "GG phí đóng gói",
      type: "AMOUNT",
      value: 5000,
      taxRate: "R8",
      autoApply: false,
      orderTypes: [],
      areaIds: [],
      active: true,
    });
    surchargeIds.push(pack.id);

    const normal = await newOrder();
    await addItems(actor, normal.id, null, [{ productId: ids.beef }]);
    expect((await getOrder(actor.branchId, normal.id)).surcharges).toEqual([]);

    const vip = await newOrder(vipTables[usedVip++]);
    await addItems(actor, vip.id, null, [{ productId: ids.beef }]);
    let view = await getOrder(actor.branchId, vip.id);
    expect(view.surcharges).toHaveLength(1);
    expect(view.surcharges[0]).toMatchObject({
      name: "GG phí phục vụ VIP",
      auto: true,
      amount: 8250,
    });
    expect((await row(vip.id)).surchargeTotal).toBe(8250);

    // Chuyển sang khu thường: phí VIP gỡ; chuyển lại VIP: áp lại
    await moveTable(actor, vip.id, null, { toTableId: freeTable() });
    expect((await row(vip.id)).surchargeTotal).toBe(0);
    await moveTable(actor, vip.id, null, { toTableId: vipTables[usedVip++] });
    expect((await row(vip.id)).surchargeTotal).toBe(8250);

    // Thu ngân tắt: đổi sang mang về rồi về lại tại bàn VIP vẫn giữ tắt
    await setOrderSurcharge(actor, vip.id, null, { surchargeId: fee.id, active: false });
    expect((await row(vip.id)).surchargeTotal).toBe(0);
    await changeOrderType(actor, vip.id, null, { type: "TAKEAWAY" });
    await changeOrderType(actor, vip.id, null, { type: "DINE_IN", tableId: vipTables[usedVip++] });
    view = await getOrder(actor.branchId, vip.id);
    expect(view.surcharges.find((s) => s.surchargeId === fee.id)).toMatchObject({ active: false });
    expect((await row(vip.id)).surchargeTotal).toBe(0);

    // Bật tay một khoản không tự áp dụng; thuế suất riêng của khoản chụp vào đơn
    await setOrderSurcharge(actor, vip.id, null, { surchargeId: pack.id, active: true });
    view = await getOrder(actor.branchId, vip.id);
    expect(view.surcharges.find((s) => s.surchargeId === pack.id)).toMatchObject({
      active: true,
      auto: false,
      amount: 5000,
      taxRateBp: 800,
    });
    expect((await row(vip.id)).surchargeTotal).toBe(5000);
  });
});

describe("T1B.6 tính tiền đủ các bước trên đơn thật", () => {
  it("giảm giá món, giảm giá đơn, hai khoản thu khác, thuế, làm tròn: cột trên đơn khớp hàm tính tiền", async () => {
    await updateSettings(actor, { "rounding.step": 1000 });
    try {
      const o = await newOrder(vipTables[usedVip++]);
      await addItems(actor, o.id, null, [
        { productId: ids.beef, quantity: 2 },
        { productId: ids.beer, quantity: 3 },
      ]);
      const beef = await lineOf(o.id, ids.beef);
      await setItemDiscount(
        actor,
        o.id,
        null,
        beef.id,
        { type: "PERCENT", value: 1000, reason: "Khách quen" },
        null,
      );
      await setOrderDiscount(
        actor,
        o.id,
        null,
        { type: "AMOUNT", value: 17000, reason: "Sinh nhật" },
        null,
      );
      await setOrderSurcharge(actor, o.id, null, { surchargeId: surchargeIds[1], active: true });
      const r = await row(o.id);
      // Tiền hàng: 330.000 − 33.000 + 75.000 = 372.000; giảm đơn 17.000 → 355.000
      // Phí phục vụ VIP 5% × 355.000 = 17.750; phí đóng gói 5.000 → 377.750 → làm tròn 378.000
      expect(r.itemsTotal).toBe(372000);
      expect(r.orderDiscount).toBe(17000);
      expect(r.surchargeTotal).toBe(22750);
      expect(r.rounding).toBe(250);
      expect(r.total).toBe(378000);
      const view = await getOrder(actor.branchId, o.id);
      expect(view.totals.total).toBe(r.total);
      expect(view.totals.taxTotal).toBe(r.taxTotal);
      const buckets = view.totals.taxBuckets;
      expect(buckets.map((b) => b.rateBp)).toEqual([1000, 800]);
      expect(buckets.reduce((s, b) => s + b.tax, 0)).toBe(r.taxTotal);
    } finally {
      await updateSettings(actor, { "rounding.step": saved["rounding.step"] });
    }
  });
});

describe("1B.1.7 giảm giá cả đơn khi tách, ghép (KE-HOACH 5.7)", () => {
  it("tách: % áp cho cả đơn mới; số tiền ở lại đơn gốc kèm lời nhắc; ghép: đơn nguồn có giảm giá phải bỏ trước", async () => {
    const a = await newOrder();
    await addItems(actor, a.id, null, [{ productId: ids.beef }, { productId: ids.rice }]);
    await setOrderDiscount(
      actor,
      a.id,
      null,
      { type: "PERCENT", value: 1000, reason: "Khách quen" },
      null,
    );
    const rice = await lineOf(a.id, ids.rice);
    const split = await splitOrder(actor, a.id, null, {
      lines: [{ itemId: rice.id, quantity: 1 }],
      target: { kind: "bill" },
      guests: 0,
    });
    expect(split.discountNotice).toBeNull();
    expect((await row(split.targetOrderId)).orderDiscount).toBe(9500);
    expect((await row(a.id)).orderDiscount).toBe(16500);

    const b = await newOrder();
    await addItems(actor, b.id, null, [{ productId: ids.beef }, { productId: ids.rice }]);
    await setOrderDiscount(
      actor,
      b.id,
      null,
      { type: "AMOUNT", value: 30000, reason: "Khách quen" },
      null,
    );
    const rice2 = await lineOf(b.id, ids.rice);
    const split2 = await splitOrder(actor, b.id, null, {
      lines: [{ itemId: rice2.id, quantity: 1 }],
      target: { kind: "table", tableId: freeTable() },
      guests: 0,
    });
    expect(split2.discountNotice).toMatch(/30\.000đ vẫn ở đơn/);
    expect((await row(split2.targetOrderId)).orderDiscount).toBe(0);
    expect((await row(b.id)).orderDiscount).toBe(30000);

    const c = await newOrder();
    await addItems(actor, c.id, null, [{ productId: ids.rice }]);
    await expect(mergeOrders(actor, c.id, null, { sourceOrderIds: [b.id] })).rejects.toThrow(
      /giảm giá cả đơn/,
    );
    await setOrderDiscount(actor, b.id, null, { type: "AMOUNT", value: 0 }, null);
    await mergeOrders(actor, c.id, null, { sourceOrderIds: [b.id] });
    expect((await row(c.id)).itemsTotal).toBe(95000 + 165000);
  });
});

describe("T1B.19 thuế suất chung đổi theo ngày", () => {
  it("đơn trước ngày đổi giữ 8%, đơn từ ngày đổi tính 10%; bia luôn 10%; in lại vẫn đúng thuế suất cũ", async () => {
    const today = (await row((await newOrder()).id)).businessDay;
    const before = await newOrder();
    await addItems(actor, before.id, null, [{ productId: ids.beef }, { productId: ids.beer }]);
    // Từ hôm nay đổi sang 10%: đơn mới gọi món sau đó tính 10%
    await updateSettings(actor, { "tax.switchDay": today });
    try {
      const after = await newOrder();
      await addItems(actor, after.id, null, [{ productId: ids.beef }, { productId: ids.beer }]);
      const rates = async (orderId: string) =>
        (
          await prisma.orderItem.findMany({ where: { orderId }, orderBy: { unitPrice: "desc" } })
        ).map((i) => i.taxRateBp);
      expect(await rates(before.id)).toEqual([800, 1000]);
      expect(await rates(after.id)).toEqual([1000, 1000]);
      // Tính lại đơn cũ (ví dụ thêm giảm giá) vẫn giữ thuế suất đã chụp
      await setOrderDiscount(
        actor,
        before.id,
        null,
        { type: "PERCENT", value: 500, reason: "Khách quen" },
        null,
      );
      expect(await rates(before.id)).toEqual([800, 1000]);
      const view = await getOrder(actor.branchId, before.id);
      const bill = billDataFromView(view, { method: "DEDUCTION", pricesIncludeTax: true });
      expect(bill.taxBuckets.map((b) => b.rateBp)).toEqual([1000, 800]);
      expect(bill.lines.map((l) => l.taxRateBp)).toEqual([800, 1000]);
    } finally {
      await updateSettings(actor, { "tax.switchDay": saved["tax.switchDay"] });
    }
  });
});

describe("T1B.20 bảng thuế trên màn hình và bản in khớp hàm tính tiền", () => {
  for (const pricesIncludeTax of [true, false]) {
    it(`giá ${pricesIncludeTax ? "đã gồm" : "chưa gồm"} thuế: tổng tiền thuế các mức bằng tiền thuế của đơn`, async () => {
      await updateSettings(actor, { "tax.pricesIncludeTax": pricesIncludeTax });
      try {
        const o = await newOrder(vipTables[usedVip++]);
        await addItems(actor, o.id, null, [
          { productId: ids.beef, quantity: 3 },
          { productId: ids.rice },
          { productId: ids.beer, quantity: 7 },
        ]);
        await sendToKitchen(actor, o.id, null);
        await setOrderDiscount(
          actor,
          o.id,
          null,
          { type: "PERCENT", value: 700, reason: "Khách quen" },
          null,
        );
        await setOrderSurcharge(actor, o.id, null, { surchargeId: surchargeIds[1], active: true });
        const r = await row(o.id);
        const view = await getOrder(actor.branchId, o.id);
        const screenTax = view.totals.taxBuckets.reduce((s, b) => s + b.tax, 0);
        expect(screenTax).toBe(r.taxTotal);
        expect(r.taxAdded).toBe(pricesIncludeTax ? 0 : r.taxTotal);

        const bill = billDataFromView(view, { method: "DEDUCTION", pricesIncludeTax });
        const doc = billDoc("PROVISIONAL", bill, TEMPLATE_DEFAULTS.PROVISIONAL, { name: "Thử" });
        const rows = doc.blocks.flatMap((b) =>
          b.type === "cols" && /^[A-Z] \d+%/.test(b.cols[0].text) ? [b.cols] : [],
        );
        const printedTax = rows.reduce((s, c) => s + Number(c[2].text.replace(/\D/g, "")), 0);
        expect(printedTax).toBe(r.taxTotal);
        expect(bill.total).toBe(r.total);

        // Hàm tính tiền chạy lại từ đầu trên dữ liệu bản in cũng ra đúng tổng
        const again = priceOrder({
          settings: {
            taxMethod: "DEDUCTION",
            pricesIncludeTax,
            roundingStep: saved["rounding.step"],
            roundingMode: saved["rounding.mode"],
          },
          lines: view.items.map((i) => ({
            id: i.id,
            unitPrice: i.unitPrice,
            quantity: Math.round(i.quantity * 1000),
            modifierTotal: i.modifierTotal,
            discount: i.discount,
            taxRateBp: i.taxRateBp,
          })),
          orderDiscount: view.discount,
          surcharges: view.surcharges.filter((s) => s.active),
        });
        expect(again.taxTotal).toBe(r.taxTotal);
        expect(again.total).toBe(r.total);
      } finally {
        await updateSettings(actor, { "tax.pricesIncludeTax": saved["tax.pricesIncludeTax"] });
      }
    });
  }
});

describe("T1B.7 thuế theo phương pháp tính", () => {
  it("trực tiếp: không tách dòng thuế trên đơn và bản in; khấu trừ: tách đúng từng thuế suất", async () => {
    const o = await newOrder(vipTables[usedVip++]);
    await addItems(actor, o.id, null, [
      { productId: ids.beef, quantity: 2 },
      { productId: ids.beer, quantity: 4 },
    ]);
    try {
      await updateSettings(actor, { "tax.method": "DIRECT" });
      await setOrderDiscount(
        actor,
        o.id,
        null,
        { type: "AMOUNT", value: 10000, reason: "Khách quen" },
        null,
      );
      const direct = await getOrder(actor.branchId, o.id);
      expect(direct.totals.taxTotal).toBe(0);
      expect(direct.totals.taxAdded).toBe(0);
      // Phòng VIP tự áp phí phục vụ; trực tiếp thì tổng chỉ gồm tiền hàng, giảm giá, thu khác
      const fees = direct.surcharges.filter((x) => x.active).reduce((t, x) => t + x.amount, 0);
      expect(direct.totals.total).toBe(direct.totals.itemsTotal - 10000 + fees);
      const bill = billDataFromView(direct, { method: "DIRECT", pricesIncludeTax: true });
      const doc = billDoc("PROVISIONAL", bill, TEMPLATE_DEFAULTS.PROVISIONAL, { name: "Thử" });
      const text = JSON.stringify(doc.blocks);
      expect(text).not.toMatch(/Tiền thuế|thuế GTGT/i);

      await updateSettings(actor, { "tax.method": "DEDUCTION" });
      await setOrderDiscount(actor, o.id, null, { type: "AMOUNT", value: 0, reason: "" }, null);
      const deduction = await getOrder(actor.branchId, o.id);
      const rates = deduction.totals.taxBuckets.filter((b) => b.tax > 0).map((b) => b.rateBp);
      expect(rates.sort()).toEqual([1000, 800].sort());
      expect(deduction.totals.taxTotal).toBe(
        deduction.totals.taxBuckets.reduce((s, b) => s + b.tax, 0),
      );
    } finally {
      await updateSettings(actor, { "tax.method": saved["tax.method"] });
    }
  });
});
