import { createHmac } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as adminRoute from "@/app/api/admin/gateways/route";
import * as settingsRoute from "@/app/api/admin/settings/route";
import * as pay2sRoute from "@/app/api/pay2s/route";
import * as webhook from "@/app/api/sepay/route";
import { prisma } from "@/lib/db";
import { P } from "@/modules/auth/permissions";
import { desk } from "@/modules/guest/desk";
import { getPosSetup } from "@/modules/orders/pos-setup";
import { openSecret } from "@/modules/payments/gateway-secret";
import type { Gateway } from "@/modules/payments/gateway-names";
import { gatewaySettings, saveGateway, switchGateway } from "@/modules/payments/gateways";
import { transferQr } from "@/modules/payments/payments";
import { parseVietQr } from "@/modules/payments/vietqr";
import {
  ACCOUNT,
  BANK,
  OLD_ACCOUNT,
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
import { noParams, request } from "./helpers";

// SePay (5.6.9) và dùng hai cổng cùng lúc (5.6.10). Gói tin theo bảng "Payload" trong tài liệu webhook của
// SePay, ký bằng khóa thử theo đúng công thức ở trang "Xác thực". Không bài nào gọi tới SePay hay Pay2S.

const KEY = "khoa-ky-thu-cn1-0123456789abcdef";
const KEY2 = "khoa-ky-thu-cn2-fedcba9876543210";
const TOKEN = "khoa-thu-pay2s-0123456789abcdef";
const sepay = (o: GatewayState = {}, branchId?: string) => setGateway("SEPAY", o, branchId);
const pay2s = (o: GatewayState = {}, branchId?: string) => setGateway("PAY2S", o, branchId);
const linkOf = (provider: Gateway, branchId = kit.b) =>
  prisma.gatewayLink.findUniqueOrThrow({ where: { branchId_provider: { branchId, provider } } });

let seq = 92_000_000;
const packet = (content: string, transferAmount: number, extra: object = {}) => {
  seq += 1;
  return {
    id: seq,
    gateway: "Vietcombank",
    transactionDate: "2026-12-23 10:00:00",
    accountNumber: ACCOUNT,
    subAccount: "",
    code: null,
    content,
    transferType: "in",
    description: `NGUYEN VAN A ${content}`,
    transferAmount,
    accumulated: 0,
    referenceCode: `FT${seq}`,
    ...extra,
  };
};
type Sent = ReturnType<typeof packet>;

const now = () => Math.floor(Date.now() / 1000);
const sign = (raw: string, at: number | string, key: string) =>
  "sha256=" + createHmac("sha256", key).update(`${at}.${raw}`).digest("hex");
interface Options {
  cn?: string;
  key?: string;
  at?: number | string;
  raw?: string;
  headers?: Record<string, string>;
}
const send = (body: unknown, { cn = "CN1", key = KEY, at = now(), raw, headers }: Options = {}) => {
  const text = raw ?? JSON.stringify(body);
  return webhook.POST(
    new Request(`http://localhost/api/sepay?cn=${cn}`, {
      method: "POST",
      headers: headers ?? {
        "content-type": "application/json",
        "x-sepay-signature": sign(text, at, key),
        "x-sepay-timestamp": String(at),
      },
      body: text,
    }),
  );
};
const ok = async (body: unknown, opts: Options = {}) => accepted(await send(body, opts));
const creditOf = (t: { id: number }) =>
  prisma.bankCredit.findUniqueOrThrow({ where: { externalId: `sepay:${t.id}` } });

/** Tin của Pay2S về đúng lần chuyển đó: mã giao dịch khác, câu nội dung chép hơi khác. */
const fromPay2s = async (t: Sent, { cn = "CN1", token = TOKEN, ref = "", same = false } = {}) => {
  seq += 1;
  const id = seq;
  const send = () =>
    pay2sRoute.POST(
      new Request(`http://localhost/api/pay2s?cn=${cn}`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({
          transactions: [
            {
              id,
              gateway: "VCB",
              transactionDate: t.transactionDate,
              transactionNumber: ref,
              accountNumber: t.accountNumber,
              content: same ? t.content : `MBVCB.77.${t.content}.CT tu 0123`,
              transferType: "IN",
              transferAmount: t.transferAmount,
            },
          ],
        }),
      }),
    );
  await accepted(await send());
  return { again: async () => accepted(await send()) };
};
const ofOrder = (orderId: string) => prisma.bankCredit.count({ where: { orderId } });
const qrAccount = async () => {
  const code = "DH-000001";
  const qr = parseVietQr((await transferQr(kit.b, 50_000, code))!.data);
  return { accountNo: qr.accountNo, content: qr.content };
};

beforeAll(() => startKit("SEP2"));
beforeEach(async () => {
  await prisma.gatewayLink.deleteMany({});
  await sepay({ key: KEY });
});
afterAll(stopKit);

describe("T5.21 xác thực chữ ký của SePay", () => {
  it("sai khóa, quá giờ, bị sửa, thiếu chữ ký, sai chi nhánh đều bị từ chối và không ghi gì", async () => {
    const o = await newOrder();
    const before = await credits();
    const good = packet(o.memo, o.total);
    const raw = JSON.stringify(good);
    const at = now();
    const signed = { "x-sepay-signature": sign(raw, at, KEY), "x-sepay-timestamp": String(at) };
    const cases: [string, Options][] = [
      ["sai khóa", { key: "khoa-sai-hoan-toan" }],
      ["cũ hơn 5 phút", { at: at - 301 }],
      ["giờ ở tương lai", { at: at + 330 }],
      ["giờ không phải số", { at: "hom-nay" }],
      ["thiếu cả hai", { headers: {} }],
      ["thiếu giờ", { headers: { "x-sepay-signature": signed["x-sepay-signature"] } }],
      ["thiếu chữ ký", { headers: { "x-sepay-timestamp": String(at) } }],
      ["đổi giờ sau khi ký", { headers: { ...signed, "x-sepay-timestamp": String(at + 1) } }],
      ["sửa số tiền", { headers: signed, raw: raw.replace(`${o.total}`, `${o.total}0`) }],
      ["kiểu API Key", { headers: { authorization: `Apikey ${KEY}` } }],
      ["chi nhánh lạ", { cn: "KHONGCO" }],
      ["không ghi chi nhánh", { cn: "" }],
      ["chi nhánh chưa bật", { cn: "SEP2" }],
    ];
    for (const [name, opts] of cases) {
      const r = await send(good, { raw, ...opts });
      expect(r.status, name).toBe(401);
      expect(await r.json()).toEqual({ success: false });
    }
    // Khóa của chi nhánh này không ký được cho chi nhánh khác
    await sepay({ key: KEY2, accountNo: "9990001112" }, kit.c);
    expect((await send(good, { cn: "SEP2" })).status).toBe(401);
    expect(await credits()).toBe(before);
    expect(await payments(o.id)).toBe(0);
    await ok(good, { at: at - 200 });
    expect((await state(o.id)).status).toBe("COMPLETED");
  });

  it("đúng chữ ký nhưng gói hỏng thì báo chưa nhận và nói rõ ở trang cài đặt", async () => {
    expect((await send(null, { raw: "id=1&transferType=in" })).status).toBe(400);
    expect((await linkOf("SEPAY")).lastNote).toContain("application/json");
    for (const bad of [[], {}, null, packet("x", 0), packet("x", -5), packet("x", 1.5)])
      expect((await send(bad)).status, JSON.stringify(bad)).toBe(400);
    expect((await linkOf("SEPAY")).lastNote).toContain("SePay");
    expect((await send(null, { raw: JSON.stringify("x".repeat(300_000)) })).status).toBe(413);
  });

  it("nút Gửi thử của SePay báo thành công mà không ghi khoản tiền nào", async () => {
    const before = await credits();
    await ok(packet("SEVN63DC8E5C chuyen tien", 5_000_000, { id: 0, accountNumber: "1017588888" }));
    await ok(packet("DH000001", 10_000, { id: 0 }));
    expect(await credits()).toBe(before);
    const { lastNote, lastAt } = await linkOf("SEPAY");
    expect(lastNote).toContain("gửi thử");
    expect(Date.now() - lastAt!.getTime()).toBeLessThan(60_000);
  });
});

describe("T5.21 ghi nhận tiền về qua SePay", () => {
  it("khớp đủ thì tự ghi thu; gửi lại và gửi cùng lúc chỉ ghi một lần", async () => {
    const o = await newOrder();
    const t = packet(o.memo, o.total);
    await Promise.all(Array.from({ length: 6 }, () => ok(t)));
    await ok({ ...t, id: String(t.id) });
    expect(await state(o.id)).toMatchObject({ status: "COMPLETED", paidTotal: o.total });
    expect(await creditOf(t)).toMatchObject({
      status: "PAID",
      source: "SEPAY",
      bankRef: t.referenceCode,
      accountNo: ACCOUNT,
      applied: o.total,
    });
    expect(await ofOrder(o.id)).toBe(1);
    expect(await payments(o.id)).toBe(1);
  });

  it("thiếu, thừa, sai nội dung thì chờ người xử lý như Pay2S", async () => {
    const o = await newOrder();
    const cases = [
      [packet(o.memo, o.total - 1_000), "SHORT"],
      [packet(o.memo, o.total + 1_000), "OVER"],
      [packet("chuyen tien an toi", o.total), "NO_CODE"],
      [packet("CN1DH99999999", o.total), "NO_ORDER"],
    ] as const;
    for (const [t, reason] of cases) {
      await ok(t);
      expect(await creditOf(t)).toMatchObject({ status: "UNMATCHED", reason });
    }
    expect((await state(o.id)).status).toBe("OPEN");
    expect(await payments(o.id)).toBe(0);
  });

  it("tiền ra và tài khoản khác không lên màn thu ngân", async () => {
    const o = await newOrder();
    const before = await credits();
    await ok(packet(o.memo, o.total, { transferType: "out" }));
    await ok(packet(o.memo, o.total, { accountNumber: "5555666677" }));
    expect((await linkOf("SEPAY")).lastNote).toContain("…6677");
    expect(await credits()).toBe(before);
    expect(await payments(o.id)).toBe(0);
  });

  it("tài khoản ảo: mã QR dùng số VA, tin báo có số VA thì nhận, VA khác thì bỏ qua", async () => {
    await sepay({ bankBin: "970448", accountNo: "VQRQ12345678" });
    expect((await qrAccount()).accountNo).toBe("VQRQ12345678");
    const o = await newOrder();
    const main = "0999888777"; // số tài khoản chính mà SePay ghi ở accountNumber
    await ok(packet(o.memo, o.total, { accountNumber: main, subAccount: "VQRQ99999999" }));
    expect(await payments(o.id)).toBe(0);
    await ok(packet(o.memo, o.total, { accountNumber: main, subAccount: "vqrq12345678" }));
    expect((await state(o.id)).status).toBe("COMPLETED");
  });

  it("VietinBank: nội dung có chữ SEVQR như SePay đòi và đọc lại vẫn đúng đơn", async () => {
    await sepay({ bankBin: "970415" });
    expect((await getPosSetup(kit.b)).payment.transferPrefix).toBe("SEVQR CN1");
    expect((await qrAccount()).content).toBe("SEVQR CN1DH000001");
    for (const memo of [(m: string) => `SEVQR ${m}`, (m: string) => `SEVQR${m}-CHUYEN TIEN`]) {
      const o = await newOrder();
      await ok(packet(memo(o.memo), o.total));
      expect((await state(o.id)).status).toBe("COMPLETED");
    }
    // Ngân hàng khác và Pay2S không cần chữ này
    await sepay();
    expect((await qrAccount()).content).toBe("CN1DH000001");
  });
});

describe("T5.22 bật tắt hai cổng", () => {
  const flip = (body: object) => switchGateway({ actor: act(), canCollect: true }, body as never);

  it("bật thêm cổng thứ hai thì mã QR giữ nguyên tài khoản; chọn lại được; tắt hết thì về như cũ", async () => {
    await pay2s({ key: TOKEN, accountNo: "2222333344" });
    expect(await gatewaySettings(kit.b)).toMatchObject({ qr: "SEPAY" });
    expect((await qrAccount()).accountNo).toBe(ACCOUNT);
    await flip({ qr: "PAY2S" });
    expect((await qrAccount()).accountNo).toBe("2222333344");
    await flip({ provider: "PAY2S", enabled: false });
    expect(await qrAccount()).toEqual({ accountNo: ACCOUNT, content: "CN1DH000001" });
    // Bật lại thì vẫn không tự đổi tài khoản khách đang quét
    await flip({ provider: "PAY2S", enabled: true });
    expect((await qrAccount()).accountNo).toBe(ACCOUNT);
    await flip({ provider: "PAY2S", enabled: false });
    await flip({ provider: "SEPAY", enabled: false });
    expect(await qrAccount()).toEqual({ accountNo: OLD_ACCOUNT, content: "DH000001" });
    expect(await gatewaySettings(kit.b)).toMatchObject({ qr: null });
    await expect(flip({ qr: "PAY2S" })).rejects.toThrow("đang tắt");
  });

  it("tắt cổng nào thì cổng đó bị từ chối, cổng kia vẫn chạy", async () => {
    await pay2s({ key: TOKEN });
    await flip({ provider: "SEPAY", enabled: false });
    const o = await newOrder();
    const t = packet(o.memo, o.total);
    expect((await send(t)).status).toBe(401);
    expect(await payments(o.id)).toBe(0);
    await fromPay2s(t);
    expect((await state(o.id)).status).toBe("COMPLETED");
    // Bật SePay lại rồi SePay mới gửi lại tin cũ: vẫn là một khoản
    await flip({ provider: "SEPAY", enabled: true });
    await ok(t);
    expect(await ofOrder(o.id)).toBe(1);
    expect(await payments(o.id)).toBe(1);
  });

  it("tự ghi thu dùng chung cho cả hai cổng và cần quyền thu tiền", async () => {
    await pay2s({ key: TOKEN });
    await flip({ autoPay: false });
    for (const report of [ok, fromPay2s]) {
      const o = await newOrder();
      await report(packet(o.memo, o.total));
      expect((await state(o.id)).status).toBe("OPEN");
      expect(await ofOrder(o.id)).toBe(1);
    }
    const noCollect = { actor: act(), canCollect: false };
    await expect(switchGateway(noCollect, { autoPay: true })).rejects.toThrow("quyền thu tiền");
    expect((await gatewaySettings(kit.b)).autoPay).toBe(false);
    // Đang tự ghi thu thì người không có quyền thu tiền không đổi được khóa, tài khoản, không bật thêm cổng
    await flip({ autoPay: true });
    const own = { ...BANK, provider: "SEPAY" as const, key: "khoa-cua-nguoi-khac" };
    await expect(saveGateway(noCollect, own)).rejects.toThrow("quyền thu tiền");
    await switchGateway(noCollect, { provider: "SEPAY", enabled: false });
    await expect(switchGateway(noCollect, { provider: "SEPAY", enabled: true })).rejects.toThrow(
      "quyền thu tiền",
    );
    // Chưa có cổng nào thì cài được, nhưng tiền về chờ người bấm
    await prisma.gatewayLink.deleteMany({});
    const first = await saveGateway(noCollect, own);
    expect(first).toMatchObject({ autoPay: false, qr: "SEPAY" });
  });
});

describe("T5.22 hai cổng cùng báo một lần chuyển", () => {
  beforeEach(() => pay2s({ key: TOKEN }));

  it("báo lần lượt, gửi lại, hay cùng lúc: một khoản tiền, một khoản thu", async () => {
    const o = await newOrder();
    const t = packet(o.memo, o.total);
    await ok(t);
    const p = await fromPay2s(t);
    await ok(t);
    await p.again();
    expect(await ofOrder(o.id)).toBe(1);
    expect(await creditOf(t)).toMatchObject({ secondId: expect.stringMatching(/^pay2s:/) });
    expect(await payments(o.id)).toBe(1);

    for (let i = 0; i < 4; i++) {
      const o2 = await newOrder();
      const t2 = packet(o2.memo, o2.total);
      await Promise.all([ok(t2), fromPay2s(t2), ok(t2)]);
      expect(await ofOrder(o2.id)).toBe(1);
      expect(await payments(o2.id)).toBe(1);
      expect(await state(o2.id)).toMatchObject({ status: "COMPLETED", paidTotal: o2.total });
    }
  });

  it("chuyển thiếu một nửa: tin của cổng kia không bị tính là nửa còn lại", async () => {
    const o = await newOrder();
    const half = o.total / 2;
    const t = packet(o.memo, half);
    await ok(t);
    const { id } = await creditOf(t);
    expect((await deskPost({ op: "credit", id, orderId: o.id, collect: half })).status).toBe(200);
    await fromPay2s(t);
    expect(await state(o.id)).toMatchObject({ status: "OPEN", paidTotal: half });
    expect(await ofOrder(o.id)).toBe(1);
  });

  it("hai người cùng chuyển số tiền bằng nhau cho một đơn: ra đúng hai khoản", async () => {
    const o = await newOrder();
    const half = o.total / 2;
    const [t1, t2] = [packet(o.memo, half), packet(o.memo, half)];
    await ok(t1);
    await fromPay2s(t2); // hai cổng báo không theo cùng thứ tự
    await ok(t2);
    await fromPay2s(t1);
    expect(await ofOrder(o.id)).toBe(2);
    const rows = await prisma.bankCredit.findMany({ where: { orderId: o.id } });
    expect(rows.every((r) => r.secondId)).toBe(true);
    for (const { id } of rows) await deskPost({ op: "credit", id, orderId: o.id, collect: half });
    expect(await state(o.id)).toMatchObject({ status: "COMPLETED", paidTotal: o.total });
  });

  it("nội dung không có mã đơn: danh sách chờ chỉ có một dòng", async () => {
    const mine = async () =>
      (await desk(kit.b, { [P.PAYMENT]: "ALL" })).credits.filter((x) => x.amount === 77_000);
    const t = packet("nguyen van a chuyen tien", 77_000);
    await ok(t);
    await fromPay2s(t, { ref: t.referenceCode });
    expect(await mine()).toHaveLength(1);
    // Cổng kia không gửi mã của ngân hàng thì ghép theo câu nội dung
    const next = packet("le van c chuyen tien", 77_000);
    await fromPay2s(next, { same: true });
    await ok(next);
    expect(await mine()).toHaveLength(2);
    // Người khác chuyển đúng số tiền đó là một khoản riêng
    await fromPay2s(packet("tran thi b chuyen tien", 77_000));
    expect(await mine()).toHaveLength(3);
    // Pay2S đã tắt thì không thể báo khoản mới này: câu nội dung có giống cũng là khách khác
    await switchGateway({ actor: act(), canCollect: true }, { provider: "PAY2S", enabled: false });
    await ok(packet("MBVCB.77.tran thi b chuyen tien.CT tu 0123", 77_000));
    expect(await mine()).toHaveLength(4);
  });

  it("mỗi chi nhánh một cổng, chung tài khoản: tiền vào đúng chi nhánh, chỉ một lần", async () => {
    await prisma.gatewayLink.deleteMany({});
    await pay2s({ key: TOKEN });
    await sepay({ key: KEY2 }, kit.c);
    const o = await newOrder(kit.c);
    const t = packet(o.memo, o.total);
    await Promise.all([fromPay2s(t), ok(t, { cn: "SEP2", key: KEY2 })]);
    expect(await prisma.bankCredit.findMany({ where: { orderId: o.id } })).toEqual([
      expect.objectContaining({ branchId: kit.c, status: "PAID" }),
    ]);
    expect(await payments(o.id)).toBe(1);
  });
});

describe("T5.23 khóa ký của SePay", () => {
  it("không bao giờ trả lại khóa, không ghi vào nhật ký, trong cơ sở dữ liệu chỉ có bản mã hóa", async () => {
    const secret = "khoa-ky-chi-de-thu-7777777777";
    const PATH = "/api/admin/gateways";
    const body = { provider: "SEPAY", ...BANK, key: secret };
    const saved = await adminRoute.PUT(
      request(PATH, { method: "PUT", token: kit.owner, body }),
      noParams,
    );
    expect(saved.status).toBe(200);
    const get = (route: typeof adminRoute | typeof settingsRoute, path: string) =>
      route.GET(request(path, { token: kit.owner }), noParams);
    const row = await linkOf("SEPAY");
    const seen = JSON.stringify([
      await saved.json(),
      await (await get(adminRoute, PATH)).json(),
      await (await get(settingsRoute, "/api/admin/settings")).json(),
      await getPosSetup(kit.b),
      await prisma.auditLog.findMany({ where: { action: "gateway.save" } }),
      await prisma.setting.findMany(),
      row,
    ]);
    expect(seen).not.toContain(secret);
    expect(seen).not.toContain(Buffer.from(secret).toString("base64"));
    expect(seen).toContain("Đã đổi");
    const answer = await (await get(adminRoute, PATH)).text();
    expect(answer).not.toContain(row.secret);
    expect(answer).not.toMatch(/"(secret|tokenHash)"/);
    await ok(packet("thu khoa moi", 1_000), { key: secret });
    expect((await send(packet("khoa cu", 1_000))).status).toBe(401);
  });

  it("bản mã hóa chép sang chi nhánh khác hay bị sửa thì không dùng được, chủ quán được báo dán lại", async () => {
    const { secret } = await linkOf("SEPAY");
    expect(openSecret(kit.b, secret)).toBe(KEY);
    expect(openSecret(kit.c, secret)).toBeNull();
    expect(openSecret(kit.b, null)).toBeNull();
    expect(openSecret(kit.b, "hong")).toBeNull();
    const broken = Buffer.from(secret!, "base64");
    broken[broken.length - 1] ^= 1;
    await prisma.gatewayLink.updateMany({
      where: { branchId: kit.b },
      data: { secret: broken.toString("base64") },
    });
    expect((await send(packet("x", 1_000))).status).toBe(401);
    const { gateways } = await gatewaySettings(kit.b);
    expect(gateways.find((g) => g.id === "SEPAY")).toMatchObject({ ready: false, keyAt: null });
    await switchGateway({ actor: act(), canCollect: true }, { provider: "SEPAY", enabled: false });
    const again = await saveGateway(
      { actor: act(), canCollect: true },
      { ...BANK, provider: "SEPAY", key: KEY },
    );
    expect(again.gateways.find((g) => g.id === "SEPAY")).toMatchObject({ enabled: true });
    await sepay({ key: KEY });
    await ok(packet("dan lai khoa", 1_000));
  });
});
