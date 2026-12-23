import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as adminRoute from "@/app/api/admin/gateways/route";
import * as settingsRoute from "@/app/api/admin/settings/route";
import * as provisionalRoute from "@/app/api/orders/[id]/provisional/route";
import * as receiptRoute from "@/app/api/orders/[id]/receipt/route";
import * as transferRoute from "@/app/api/orders/[id]/transfer/route";
import * as webhook from "@/app/api/pay2s/route";
import { prisma } from "@/lib/db";
import { newId } from "@/lib/id";
import { hashToken } from "@/modules/auth/session";
import { receiveCredit } from "@/modules/guest/credit";
import { desk } from "@/modules/guest/desk";
import { addItems, cancelOrder, sendToKitchen } from "@/modules/orders/orders";
import { getPosSetup } from "@/modules/orders/pos-setup";
import { getOrder } from "@/modules/orders/queries";
import { P } from "@/modules/auth/permissions";
import { holdOrder } from "@/modules/payments/hold";
import { collectPayment, transferQr, voidPayment } from "@/modules/payments/payments";
import { parseVietQr } from "@/modules/payments/vietqr";
import type { PrintDoc } from "@/modules/printing/document";
import { subscribe } from "@/modules/realtime/bus";
import {
  ACCOUNT,
  BANK,
  accepted,
  act,
  credits,
  deskPost,
  kit,
  newOrder,
  payments,
  setGateway,
  startKit,
  state,
  stopKit,
  type GatewayState,
} from "./gateway-kit";
import { noParams, params, request } from "./helpers";

// Pay2S (5.6.6 đến 5.6.8). Gói webhook ở đây là gói giả theo đúng mẫu trong tài liệu kỹ thuật của Pay2S,
// mã bí mật là mã thử. Không bài nào gọi tới Pay2S.

const TOKEN = "khoa-thu-cn1-0123456789abcdef";
const TOKEN2 = "khoa-thu-cn2-fedcba9876543210";
const pay2s = (o: GatewayState = {}, branchId?: string) => setGateway("PAY2S", o, branchId);
const linkOf = (branchId: string) =>
  prisma.gatewayLink.findUniqueOrThrow({
    where: { branchId_provider: { branchId, provider: "PAY2S" } },
  });

let b: string, c: string;
let owner: string, cashier: string, waiter: string;
const { product, bankMethod } = kit;

let seq = 9_000_000;
/** Một giao dịch theo mẫu ở trang "Tài liệu kỹ thuật Webhook". */
const tx = (memo: string, amount: number, extra: object = {}) => {
  seq += 1;
  return {
    id: seq,
    gateway: "VCB",
    transactionDate: "2026-12-23 09:00:00",
    transactionNumber: `FT${seq}`,
    accountNumber: ACCOUNT,
    content: memo,
    transferType: "IN",
    transferAmount: amount,
    checksum: `kiem-tra-${seq}`,
    ...extra,
  };
};
const send = (
  transactions: unknown,
  { cn = "CN1", token = TOKEN as string | null, raw = undefined as string | undefined } = {},
) =>
  webhook.POST(
    new Request(`http://localhost/api/pay2s?cn=${cn}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: raw ?? JSON.stringify({ transactions }),
    }),
  );
const ok = async (transactions: unknown, opts = {}) => accepted(await send(transactions, opts));
const creditOf = (t: { id: number }) =>
  prisma.bankCredit.findUniqueOrThrow({ where: { externalId: `pay2s:${t.id}` } });
const setVia = (value: "browser" | "printer") => {
  const branchId_key = { branchId: b, key: "receipt.printVia" };
  return prisma.setting.upsert({
    where: { branchId_key },
    create: { ...branchId_key, value },
    update: { value },
  });
};

beforeAll(async () => {
  await startKit("P2S2");
  ({ b, c, owner, cashier, waiter } = kit);
});
beforeEach(async () => {
  await prisma.gatewayLink.deleteMany({});
  await pay2s({ key: TOKEN });
});
afterAll(async () => {
  await setVia("printer");
  await stopKit();
});

describe("T5.15 tạo mã QR", () => {
  it("màn thu ngân, phiếu tạm tính và đơn còn thiếu một phần đều đúng số tiền còn phải thu", async () => {
    const o = await newOrder();
    const setup = await getPosSetup(b);
    expect(setup.payment.methods.find((m) => m.kind === "BANK")?.bank).toMatchObject({
      accountNo: ACCOUNT,
      accountName: "NHA HANG THU",
    });
    expect(setup.payment.transferPrefix).toBe("CN1");
    const read = async (amount: number) => parseVietQr((await transferQr(b, amount, o.code))!.data);
    expect(await read(o.total)).toMatchObject({
      accountNo: ACCOUNT,
      amount: o.total,
      content: o.memo,
      crcOk: true,
    });
    await collectPayment(act(), o.id, null, { methodId: bankMethod[b], amount: 30_000 });
    const r = await provisionalRoute.POST(
      request(`/api/orders/${o.id}/provisional`, { token: owner, body: {} }),
      params({ id: o.id }),
    );
    expect(r.status).toBe(200);
    const job = await prisma.outboxJob.findFirstOrThrow({
      where: { branchId: b, type: "print", dedupeKey: { contains: o.id } },
      orderBy: { createdAt: "desc" },
    });
    const { doc } = job.payload as unknown as { doc: PrintDoc };
    const qr = doc.blocks.find((x) => x.type === "qr") as { data: string };
    expect(JSON.stringify(doc)).toContain(`Nội dung: ${o.memo}`); // cho khách gõ tay
    expect(parseVietQr(qr.data)).toMatchObject({
      accountNo: ACCOUNT,
      amount: o.total - 30_000,
      content: o.memo,
    });
  });

  it("tắt Pay2S thì mã QR trở lại đúng tài khoản và nội dung cũ", async () => {
    const o = await newOrder();
    await pay2s({ enabled: false });
    const setup = await getPosSetup(b);
    expect(setup.payment.methods.find((m) => m.kind === "BANK")?.bank).toMatchObject({
      accountNo: "1111222233",
    });
    expect(setup.payment.transferPrefix).toBe("");
    expect(parseVietQr((await transferQr(b, o.total, o.code))!.data)).toMatchObject({
      accountNo: "1111222233",
      content: o.code.replace("-", ""),
      amount: o.total,
    });
    const r = await send([tx(o.memo, o.total)]);
    expect(r.status).toBe(401);
    expect(await payments(o.id)).toBe(0);
  });
});

describe("T5.16 xác thực webhook", () => {
  it("sai mã, thiếu mã, sai chi nhánh đều bị từ chối và không ghi gì", async () => {
    const o = await newOrder();
    const before = await credits();
    const good = [tx(o.memo, o.total)];
    for (const opts of [
      { token: "khoa-sai" },
      { token: null },
      { token: TOKEN + "x" },
      { token: TOKEN.toUpperCase() },
      { cn: "KHONGCO" },
      { cn: "" },
      { cn: "P2S2" }, // chi nhánh chưa bật Pay2S
    ]) {
      const r = await send(good, opts);
      expect(r.status, JSON.stringify(opts)).toBe(401);
      expect(await r.json()).toEqual({ success: false });
    }
    // Mã đúng của chi nhánh này không dùng được cho chi nhánh khác
    await pay2s({ key: TOKEN2, accountNo: "9990001112" }, c);
    expect((await send(good, { cn: "P2S2" })).status).toBe(401);
    // Dấu băm nằm trong cơ sở dữ liệu không dùng thay mã được
    expect((await send(good, { token: hashToken(TOKEN) })).status).toBe(401);
    expect(await credits()).toBe(before);
    expect(await payments(o.id)).toBe(0);
  });

  it("đúng mã nhưng nội dung hỏng thì báo chưa nhận để Pay2S gửi lại", async () => {
    expect((await send(null, { raw: "{hong" })).status).toBe(400);
    expect((await send(null, { raw: "[]" })).status).toBe(400);
    expect((await send("khong phai danh sach")).status).toBe(400);
    expect((await send(null, { raw: '"' + "x".repeat(300_000) + '"' })).status).toBe(413);
    await ok([]);
  });

  it("một giao dịch hỏng không làm mất các giao dịch còn lại của gói", async () => {
    const o = await newOrder();
    const good = tx(o.memo, o.total);
    const r = await send([{ id: 1, transferType: "IN" }, null, good]);
    expect(r.status).toBe(400);
    expect((await creditOf(good)).status).toBe("PAID");
    expect((await linkOf(b)).lastNote).toMatch("2 giao dịch");
    await ok([good]);
    expect(await payments(o.id)).toBe(1);
  });
});

describe("T5.16 ghi nhận tiền về", () => {
  it("khớp đủ thì tự ghi thu, đóng đơn và báo cho màn đang mở", async () => {
    const o = await newOrder();
    const events: { type: string; data?: unknown }[] = [];
    const stop = subscribe((e) => void events.push(e));
    const t = tx(`MBVCB.123.${o.memo}.CT tu 0123`, o.total);
    await ok([t]);
    stop();
    expect(await state(o.id)).toEqual({
      status: "COMPLETED",
      paidTotal: o.total,
      paymentStatus: "PAID",
    });
    expect(await creditOf(t)).toMatchObject({
      branchId: b,
      orderId: o.id,
      status: "PAID",
      applied: o.total,
      source: "PAY2S",
      bankRef: t.transactionNumber,
      handledBy: null,
    });
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "credit.changed",
        data: { orderId: o.id, paid: true, completed: true },
      }),
    );
    const r = await transferRoute.GET(
      request(`/api/orders/${o.id}/transfer`, { token: cashier }),
      params({ id: o.id }),
    );
    expect(await r.json()).toMatchObject({ orderId: o.id, autoPaid: true, credits: [] });
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { entityId: o.id, action: "payment.collect" },
    });
    expect(audit.userName).toBe("Đối soát tự động");
  });

  it("gửi lại, gửi trùng trong một gói và gửi cùng lúc đều chỉ ghi một lần", async () => {
    const o = await newOrder();
    const t = tx(o.memo, o.total);
    await ok([t, t]);
    await Promise.all([ok([t]), ok([t]), ok([{ ...t, id: String(t.id) }])]);
    expect(await prisma.bankCredit.count({ where: { externalId: `pay2s:${t.id}` } })).toBe(1);
    expect(await payments(o.id)).toBe(1);

    const o2 = await newOrder();
    const t2 = tx(o2.memo, o2.total);
    await Promise.all(Array.from({ length: 6 }, () => ok([t2])));
    expect(await prisma.bankCredit.count({ where: { orderId: o2.id } })).toBe(1);
    expect(await payments(o2.id)).toBe(1);
    expect((await state(o2.id)).paidTotal).toBe(o2.total);
  });

  it("cùng mã giao dịch mà khác số tiền thì giữ bản đã ghi, không nhận bản mới", async () => {
    const o = await newOrder();
    const t = tx(o.memo, o.total - 1_000);
    await ok([t]);
    expect((await send([{ ...t, transferAmount: o.total }])).status).toBe(400);
    expect(await creditOf(t)).toMatchObject({ amount: o.total - 1_000, reason: "SHORT" });
    expect(await payments(o.id)).toBe(0);
  });

  it("liên kết lại tài khoản làm đổi mã giao dịch thì mã của ngân hàng vẫn chặn ghi trùng", async () => {
    const o = await newOrder();
    const t = tx(o.memo, o.total);
    await ok([t]);
    const before = await credits();
    await ok([{ ...t, id: t.id + 500_000 }]);
    expect(await credits()).toBe(before);
    expect(await payments(o.id)).toBe(1);
  });

  it("khách chuyển hai lần thì lần sau nằm chờ người xử lý", async () => {
    const o = await newOrder();
    await ok([tx(o.memo, o.total)]);
    const again = tx(o.memo, o.total);
    await ok([again]);
    expect(await creditOf(again)).toMatchObject({
      status: "UNMATCHED",
      reason: "PAID",
      orderId: o.id,
    });
    expect(await payments(o.id)).toBe(1);
  });

  it("hai khoản đủ tiền cùng về một lúc: một khoản thu, khoản kia báo đơn đã thu xong", async () => {
    const o = await newOrder();
    const [t1, t2] = [tx(o.memo, o.total), tx(o.memo, o.total)];
    await Promise.all([ok([t1]), ok([t2])]);
    expect(await payments(o.id)).toBe(1);
    expect((await state(o.id)).paidTotal).toBe(o.total);
    const { credits: list } = await desk(b, { [P.PAYMENT]: "ALL" });
    const two = list.filter((x) => x.orderId === o.id);
    expect(two.map((x) => x.status).sort()).toEqual(["PAID", "UNMATCHED"]);
    expect(two.find((x) => x.waiting)?.why).toBe("Đơn đã thu xong trước khi tiền về");
  });

  it("đơn đổi sau khi tiền về thì lý do hiện ra theo đơn hiện tại", async () => {
    const o = await newOrder();
    const t = tx(o.memo, o.total * 2);
    await ok([t]);
    const seen = async () => {
      const { credits: list } = await desk(b, { [P.PAYMENT]: "ALL" });
      const { status, why } = list.find((x) => x.orderId === o.id)!;
      return { status, why };
    };
    expect(await seen()).toEqual({ status: "UNMATCHED", why: "Khách chuyển thừa" });
    await addItems(act(), o.id, null, [{ productId: product[b], quantity: 1 }]);
    expect(await seen()).toEqual({ status: "MATCHED", why: null });
    const cash = await prisma.paymentMethod.findFirstOrThrow({
      where: { branchId: b, kind: "CASH" },
    });
    await sendToKitchen(act(), o.id, null);
    await collectPayment(act(), o.id, null, { methodId: cash.id, amount: o.total * 2 });
    expect(await seen()).toEqual({
      status: "UNMATCHED",
      why: "Đơn đã thu xong trước khi tiền về",
    });
  });

  it("bộ chuyển tiếp chung vẫn đòi nội dung đúng nguyên mã đơn như trước", async () => {
    const o = await newOrder();
    const d = { amount: o.total, direction: "IN" as const, currency: "VND" as const };
    const code = o.code.replace("-", "");
    const loose = await receiveCredit(b, { ...d, reference: newId(), memo: `CK ${code} CAM ON` });
    expect(loose).toMatchObject({ status: "UNMATCHED", orderId: null });
    const exact = await receiveCredit(b, { ...d, reference: newId(), memo: code });
    expect(exact).toMatchObject({ orderId: o.id, source: "CREDIT" });
  });

  it("tiền ra và giao dịch của tài khoản khác không lên màn thu ngân", async () => {
    const o = await newOrder();
    const before = await credits();
    await ok([tx(o.memo, o.total, { transferType: "OUT" })]);
    await ok([tx(o.memo, o.total, { accountNumber: "5555666677" })]);
    expect(await credits()).toBe(before);
    expect(await payments(o.id)).toBe(0);
    const link = await linkOf(b);
    expect(link.lastNote).toContain("…6677");
    expect(link.lastNote).not.toContain("5555666677");
  });
});

describe("T5.17 sai số tiền, sai nội dung, đơn đã đóng", () => {
  it("chuyển thiếu: giữ đơn, thu ngân ghi phần đã về, đơn còn phải thu tiếp", async () => {
    const o = await newOrder();
    const t = tx(o.memo, 60_000);
    await ok([t]);
    expect(await state(o.id)).toMatchObject({ status: "OPEN", paidTotal: 0 });
    const credit = await creditOf(t);
    expect(credit).toMatchObject({ status: "UNMATCHED", reason: "SHORT", orderId: o.id });
    // Không nói rõ số tiền thì không ghi
    expect((await deskPost({ op: "credit", id: credit.id, orderId: o.id })).status).toBe(422);
    const r = await deskPost({ op: "credit", id: credit.id, orderId: o.id, collect: 60_000 });
    expect(r.status).toBe(200);
    expect(await state(o.id)).toMatchObject({ status: "OPEN", paidTotal: 60_000 });
    expect(await creditOf(t)).toMatchObject({ status: "PAID", applied: 60_000 });
    // Phần còn lại về sau thì khớp đủ và tự đóng đơn
    await ok([tx(o.memo, o.total - 60_000)]);
    expect(await state(o.id)).toMatchObject({ status: "COMPLETED", paidTotal: o.total });
  });

  it("chuyển thừa: không tự đóng, ghi đúng phần phải thu và nhớ phần thừa", async () => {
    const o = await newOrder();
    const t = tx(o.memo, o.total + 50_000);
    await ok([t]);
    expect(await payments(o.id)).toBe(0);
    const credit = await creditOf(t);
    expect(credit).toMatchObject({ status: "UNMATCHED", reason: "OVER" });
    const wrong = { op: "credit", id: credit.id, orderId: o.id, collect: o.total + 50_000 };
    expect((await deskPost(wrong)).status).toBe(422);
    expect((await deskPost({ ...wrong, collect: o.total })).status).toBe(200);
    expect(await state(o.id)).toMatchObject({ status: "COMPLETED", paidTotal: o.total });
    expect(await creditOf(t)).toMatchObject({ amount: o.total + 50_000, applied: o.total });
  });

  it("sai nội dung: vào danh sách chờ, chọn đơn rồi mới ghi; bấm hai lần chỉ ghi một", async () => {
    const o = await newOrder();
    const t = tx("chuyen tien an toi", o.total);
    await ok([t]);
    const credit = await creditOf(t);
    expect(credit).toMatchObject({ status: "UNMATCHED", reason: "NO_CODE", orderId: null });
    const listed = (await desk(b, { [P.PAYMENT]: "ALL" })).credits.find((x) => x.id === credit.id);
    expect(listed).toMatchObject({ waiting: true, why: "Nội dung không có mã đơn" });
    const body = { op: "credit", id: credit.id, orderId: o.id, collect: o.total };
    const both = await Promise.all([deskPost(body), deskPost(body)]);
    expect(both.some((r) => r.status === 200)).toBe(true);
    expect(await payments(o.id)).toBe(1);
    expect(await state(o.id)).toMatchObject({ status: "COMPLETED", paidTotal: o.total });
  });

  it("đơn đã hủy: không ghi thu; đóng khoản tiền phải có lý do và vào nhật ký", async () => {
    const o = await newOrder();
    await cancelOrder(act(), o.id, null, "Khách đổi ý", null);
    const t = tx(o.memo, o.total);
    await ok([t]);
    const credit = await creditOf(t);
    expect(credit).toMatchObject({ status: "UNMATCHED", reason: "CANCELLED" });
    expect((await deskPost({ op: "creditClose", id: credit.id, reason: " " })).status).toBe(400);
    const close = { op: "creditClose", id: credit.id, reason: "Đã trả lại tiền cho khách" };
    expect((await deskPost(close, waiter)).status).toBe(403);
    expect((await deskPost(close)).status).toBe(200);
    expect((await deskPost(close)).status).toBe(422);
    expect(await creditOf(t)).toMatchObject({ status: "CLOSED", note: close.reason });
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: "credit.close", entityId: credit.id },
    });
    expect(log).toMatchObject({ sensitive: true, reason: close.reason });
    // Pay2S gửi lại thì khoản đã đóng vẫn đóng
    await ok([t]);
    expect((await creditOf(t)).status).toBe("CLOSED");
  });

  it("thu ngân đã bấm nhận tiền trước khi báo về: đối chiếu, không thu thêm", async () => {
    const o = await newOrder();
    await collectPayment(act(), o.id, null, { methodId: bankMethod[b], amount: o.total });
    const t = tx(o.memo, o.total);
    await ok([t]);
    const credit = await creditOf(t);
    expect(credit.reason).toBe("PAID");
    const listed = (await desk(b, { [P.PAYMENT]: "ALL" })).credits.find((x) => x.id === credit.id);
    expect(listed?.linkable).toBe(true);
    expect((await deskPost({ op: "creditLink", id: credit.id })).status).toBe(200);
    expect(await payments(o.id)).toBe(1);
    expect(await creditOf(t)).toMatchObject({ status: "PAID", applied: o.total });
    // Khoản thứ hai cùng số không còn khoản thu nào để đối chiếu
    const t2 = tx(o.memo, o.total);
    await ok([t2]);
    const second = await creditOf(t2);
    expect((await deskPost({ op: "creditLink", id: second.id })).status).toBe(422);
  });

  it("hủy khoản thu thì khoản tiền về quay lại danh sách chờ", async () => {
    const o = await newOrder();
    const t = tx(o.memo, 40_000);
    await ok([t]);
    const credit = await creditOf(t);
    await deskPost({ op: "credit", id: credit.id, orderId: o.id, collect: 40_000 });
    const { paymentId } = await creditOf(t);
    await voidPayment(act(), o.id, paymentId!, null, "Ghi nhầm đơn", null);
    expect(await creditOf(t)).toMatchObject({
      status: "UNMATCHED",
      reason: "VOIDED",
      paymentId: null,
      applied: null,
    });
    const again = { op: "credit", id: credit.id, orderId: o.id, collect: 40_000 };
    expect((await deskPost(again)).status).toBe(200);
    expect(await state(o.id)).toMatchObject({ paidTotal: 40_000 });
  });

  it("tắt tự ghi thu: khoản khớp đủ vẫn chờ thu ngân bấm", async () => {
    await pay2s({ autoPay: false });
    const o = await newOrder();
    const t = tx(o.memo, o.total);
    await ok([t]);
    expect(await creditOf(t)).toMatchObject({ status: "MATCHED", orderId: o.id });
    expect(await payments(o.id)).toBe(0);
    const { id } = await creditOf(t);
    const r = await deskPost({ op: "credit", id, orderId: o.id, collect: o.total });
    expect(r.status).toBe(200);
    expect((await state(o.id)).status).toBe("COMPLETED");
  });

  it("đang nhập hóa đơn công ty thì khoan đóng đơn, tiền về chờ bấm", async () => {
    const o = await newOrder();
    const path = `/api/orders/${o.id}/transfer`;
    const hold = (value: boolean) =>
      transferRoute.POST(
        request(path, { token: cashier, body: { hold: value } }),
        params({ id: o.id }),
      );
    expect((await hold(true)).status).toBe(200);
    const t = tx(o.memo, o.total);
    await ok([t]);
    expect((await state(o.id)).status).toBe("OPEN");
    expect((await creditOf(t)).note).toMatch("hóa đơn công ty");
    await hold(false);
    // Pay2S gửi lại sau khi nhập xong thì khoản này tự ghi
    await ok([t]);
    expect((await state(o.id)).status).toBe("COMPLETED");
    holdOrder(o.id, false);
  });

  it("còn món chưa báo bếp thì chờ thu ngân kiểm tra rồi mới đóng đơn", async () => {
    const o = await newOrder(b, false);
    const t = tx(o.memo, o.total);
    await ok([t]);
    expect((await state(o.id)).status).toBe("OPEN");
    const credit = await creditOf(t);
    expect(credit).toMatchObject({ status: "MATCHED", orderId: o.id });
    expect(credit.note).toContain("món chưa xác nhận");
    const body = { op: "credit", id: credit.id, orderId: o.id, collect: o.total };
    expect((await deskPost(body)).status).toBe(200);
    expect((await state(o.id)).status).toBe("COMPLETED");
  });

  it("chưa mở ca: tiền vẫn được lưu, chờ mở ca rồi ghi thu", async () => {
    const o = await newOrder();
    const open = { branchId: b, openSlot: 1 };
    const { id } = await prisma.shift.findFirstOrThrow({ where: open });
    await prisma.shift.update({ where: { id }, data: { openSlot: null } });
    const t = tx(o.memo, o.total);
    try {
      await ok([t]);
      expect(await creditOf(t)).toMatchObject({ status: "MATCHED", paymentId: null });
      expect((await creditOf(t)).note).toMatch(/ca/i);
    } finally {
      await prisma.shift.update({ where: { id }, data: { openSlot: 1 } });
    }
  });
});

describe("T5.18 nhiều chi nhánh", () => {
  it("hai chi nhánh trùng mã đơn, chung tài khoản: tiền vào đúng đơn của đúng chi nhánh", async () => {
    await pay2s({ key: TOKEN2 }, c);
    const [o1, o2] = [await newOrder(b), await newOrder(c)];
    const code = `DH-${String(++seq).padStart(8, "0")}`;
    for (const { id } of [o1, o2]) await prisma.order.update({ where: { id }, data: { code } });
    const digits = code.replace("-", "");
    const t = tx("P2S2" + digits, o2.total);
    // Pay2S gửi cùng giao dịch tới cả hai webhook vì chung tài khoản
    await Promise.all([ok([t]), ok([t], { cn: "P2S2", token: TOKEN2 })]);
    expect(await creditOf(t)).toMatchObject({ branchId: c, orderId: o2.id, status: "PAID" });
    expect((await state(o2.id)).status).toBe("COMPLETED");
    expect(await payments(o1.id)).toBe(0);
    // Chỉ có mã đơn, không rõ chi nhánh: chờ người xem, không đoán
    const bare = tx(digits, o1.total);
    await ok([bare]);
    expect(await creditOf(bare)).toMatchObject({ status: "UNMATCHED", reason: "NO_BRANCH" });
    expect(await payments(o1.id)).toBe(0);
  });

  it("khác tài khoản: mã của chi nhánh kia không được ghi sang đơn chi nhánh kia", async () => {
    await pay2s({ key: TOKEN2, accountNo: "9990001112" }, c);
    const o2 = await newOrder(c);
    const t = tx(o2.memo, o2.total);
    await ok([t]);
    expect(await creditOf(t)).toMatchObject({
      branchId: b,
      orderId: null,
      status: "UNMATCHED",
      reason: "OTHER_BRANCH",
    });
    expect(await payments(o2.id)).toBe(0);
    // Thu ngân chi nhánh này cũng không ghi được vào đơn của chi nhánh kia
    const { id } = await creditOf(t);
    const r = await deskPost({ op: "credit", id, orderId: o2.id, collect: o2.total });
    expect(r.status).toBe(422);
    expect(await payments(o2.id)).toBe(0);
  });
});

describe("T5.19 mã bí mật và quyền cài đặt", () => {
  const PATH = "/api/admin/gateways";
  const put = (key?: string, token = owner, extra: object = {}) =>
    adminRoute.PUT(
      request(PATH, {
        method: "PUT",
        token,
        body: { provider: "PAY2S", ...BANK, key, ...extra },
      }),
      noParams,
    );
  const flip = (body: object, token = owner) =>
    adminRoute.PATCH(request(PATH, { method: "PATCH", token, body }), noParams);

  it("không bao giờ trả lại mã, không ghi vào nhật ký hay cài đặt chung", async () => {
    const secret = "ma-bi-mat-chi-de-thu-7777777777";
    const saved = await put(`Bearer ${secret}`);
    expect(saved.status).toBe(200);
    const got = await adminRoute.GET(request(PATH, { token: owner }), noParams);
    const settings = await settingsRoute.GET(
      request("/api/admin/settings", { token: owner }),
      noParams,
    );
    const seen = JSON.stringify([
      await saved.json(),
      await got.json(),
      await settings.json(),
      await getPosSetup(b),
      await prisma.auditLog.findMany({ where: { action: "gateway.save" } }),
      await prisma.setting.findMany(),
      await prisma.gatewayLink.findMany(),
    ]);
    expect(seen).not.toContain(secret);
    expect(seen).toContain("Đã đổi");
    const answers = JSON.stringify(
      await (await adminRoute.GET(request(PATH, { token: owner }), noParams)).json(),
    );
    expect(answers).not.toContain(hashToken(secret));
    expect(answers).not.toMatch(/tokenHash/);
    // Dán cả chữ "Bearer" vẫn dùng được; mã cũ hết hiệu lực
    await ok([], { token: secret });
    expect((await send([])).status).toBe(401);
    // Lưu lại mà không dán mã thì giữ mã cũ
    expect((await put()).status).toBe(200);
    await ok([], { token: secret });
  });

  it("chỉ người có quyền cài đặt mới xem và sửa; chưa có mã thì không bật được", async () => {
    for (const token of [cashier, waiter]) {
      expect((await put(TOKEN, token)).status).toBe(403);
      expect((await flip({ provider: "PAY2S", enabled: false }, token)).status).toBe(403);
      expect((await flip({ autoPay: false }, token)).status).toBe(403);
    }
    const view = await adminRoute.GET(request(PATH, { token: cashier }), noParams);
    expect(view.status).toBe(403);
    await prisma.gatewayLink.deleteMany({});
    expect((await put()).status).toBe(400);
    expect((await put("ngan")).status).toBe(400);
    expect((await put(TOKEN, owner, { accountNo: "abc!" })).status).toBe(400);
    expect((await put(TOKEN, owner, { provider: "KHAC" })).status).toBe(400);
    expect((await flip({ provider: "PAY2S", enabled: true })).status).toBe(400);
    expect((await flip({ autoPay: true })).status).toBe(400);
    expect((await flip({ provider: "PAY2S" })).status).toBe(400);
    expect(await prisma.gatewayLink.count()).toBe(0);
  });
});

describe("5.6.8 hóa đơn sau khi tự ghi thu", () => {
  // Phiếu trả về là ảnh nên soi qua nhật ký: máy chủ ghi hành động theo đúng bản đã in
  const receipt = async (id: string) => {
    const r = await receiptRoute.POST(
      request(`/api/orders/${id}/receipt`, { token: cashier, body: { first: true } }),
      params({ id }),
    );
    expect(r.status).toBe(200);
    const { slip } = await r.json();
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { entityId: id, action: { in: ["order.print_receipt", "order.reprint_receipt"] } },
      orderBy: { id: "desc" },
    });
    return { slip: JSON.stringify(slip), action: log.action };
  };

  it("quán in bằng trình duyệt: bản đầu không ghi IN LẠI, bản sau có", async () => {
    await setVia("browser");
    try {
      const o = await newOrder();
      await ok([tx(o.memo, o.total)]);
      expect((await getOrder(b, o.id)).status).toBe("COMPLETED");
      const [first, second] = [await receipt(o.id), await receipt(o.id)];
      expect(first.action).toBe("order.print_receipt");
      expect(second.action).toBe("order.reprint_receipt");
      expect(second.slip).not.toBe(first.slip);
      // Đơn thu tay không xin được bản "đầu tiên"
      const manual = await newOrder();
      await collectPayment(act(), manual.id, null, {
        methodId: bankMethod[b],
        amount: manual.total,
      });
      expect((await receipt(manual.id)).action).toBe("order.reprint_receipt");
    } finally {
      await setVia("printer");
    }
  });
});
