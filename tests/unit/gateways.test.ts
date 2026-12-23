import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { allowedPath } from "@/modules/access/zone";
import { creditPlan } from "@/modules/payments/credit-labels";
import { holdOrder, isHeld } from "@/modules/payments/hold";
import { memoLead, virtualOnly } from "@/modules/payments/gateway-names";
import { memoCodes, memoKey, memoPrefix, transferMemo } from "@/modules/payments/memo";
import { sepaySigned } from "@/modules/payments/sepay";
import { buildVietQr, parseVietQr } from "@/modules/payments/vietqr";

// T5.15 nội dung chuyển khoản có mã chi nhánh (5.6.6) và các hàm tính đi kèm

const CN = ["CN1", "CN2"];
const only = (memo: string, prefixes = CN) => memoCodes(memo, prefixes);

describe("T5.15 nội dung chuyển khoản", () => {
  it("mã QR mang đúng số tiền, mã chi nhánh và mã đơn, đọc lại ra đúng đơn", () => {
    const content = transferMemo(memoPrefix("CN1"), "DH-000123");
    expect(content).toBe("CN1DH000123");
    const qr = parseVietQr(
      buildVietQr({ bin: "970436", accountNo: "0071000123456", amount: 185_000, content }),
    );
    expect(qr).toMatchObject({ amount: 185_000, content: "CN1DH000123", crcOk: true });
    expect(only(qr.content!)).toEqual([{ prefix: "CN1", orderCode: "DH-000123" }]);
  });

  it("không dùng Pay2S thì nội dung vẫn là mã đơn như trước", () => {
    expect(transferMemo("", "DH-000123")).toBe("DH000123");
    expect(only("DH000123")).toEqual([{ prefix: null, orderCode: "DH-000123" }]);
  });

  it("mã chi nhánh có dấu, có gạch vẫn vừa giới hạn của VietQR và đọc lại được", () => {
    const prefix = memoPrefix("Quán-2");
    expect(prefix).toBe("QUAN2");
    const content = transferMemo(prefix, "DH-000123");
    expect(content.length).toBeLessThanOrEqual(25);
    expect(memoCodes(content, [prefix])).toEqual([{ prefix, orderCode: "DH-000123" }]);
  });

  it("đọc được khi ngân hàng chèn thêm chữ ở trước và sau", () => {
    const want = [{ prefix: "CN2", orderCode: "DH-000045" }];
    for (const memo of [
      "MBVCB.8123456.CN2DH000045.CT tu 0123456789 toi 0071000123456",
      "NGUYEN VAN A chuyen tien CN2DH000045",
      "cn2dh000045",
      "CN2 DH000045",
      "CN2-DH-000045",
      "CN2DH000045-CN2DH000045",
    ])
      expect(only(memo), memo).toEqual(want);
  });

  it("không đoán: mã lạ dính liền, thiếu số, hay nhiều mã đơn", () => {
    expect(only("chuyen tien an trua")).toEqual([]);
    expect(only("")).toEqual([]);
    expect(only("DH12")).toEqual([]);
    expect(only("CN9DH000045")).toEqual([]);
    expect(only("CN1DH000001 CN1DH000002")).toHaveLength(2);
  });

  it("nội dung rất dài không làm máy chủ đứng lại", () => {
    const at = performance.now();
    only("D".repeat(200_000) + "H".repeat(200_000));
    only("DH".repeat(200_000));
    expect(performance.now() - at).toBeLessThan(500);
  });
});

it("T5.16 số tiền sẽ ghi khi khoản về đủ, thiếu, thừa", () => {
  expect(creditPlan(100_000, 100_000)).toMatchObject({ collect: 100_000, extra: 0, left: 0 });
  expect(creditPlan(60_000, 100_000)).toMatchObject({ collect: 60_000, extra: 0, left: 40_000 });
  const over = creditPlan(150_000, 100_000);
  expect(over).toMatchObject({ collect: 100_000, extra: 50_000, left: 0 });
  expect(over.result).toContain("50.000");
});

it("T5.16 giữ đơn khi đang nhập hóa đơn công ty tự hết hạn", () => {
  holdOrder("don-thu", true, 1_000);
  expect(isHeld("don-thu", 60_000)).toBe(true);
  expect(isHeld("don-thu", 91_001)).toBe(false);
  holdOrder("don-thu", true, 1_000);
  holdOrder("don-thu", false, 2_000);
  expect(isHeld("don-thu", 2_001)).toBe(false);
});

it("T5.15, T5.21 tên miền cho khách nhận được webhook nhưng không mở trang cài đặt", () => {
  for (const path of ["/api/pay2s", "/api/sepay"])
    expect(allowedPath("guest", path, "POST")).toBe(true);
  for (const path of ["/api/admin/gateways", "/api/orders/x/transfer", "/api/sepay/khac"])
    expect(allowedPath("guest", path, "GET")).toBe(false);
});

describe("T5.21 SePay", () => {
  it("chữ ký tính trên giờ gửi và nguyên văn gói tin, giữ đúng từng dấu cách", () => {
    const at = 1_797_990_000;
    const raw = Buffer.from('{ "content":"Chuyển tiền",\n "id": 1 }');
    const sig = (b: Buffer) =>
      "sha256=" + createHmac("sha256", "khoa-thu").update(`${at}.`).update(b).digest("hex");
    const check = (time: string, s: string | null, b: Buffer, late = 0) =>
      sepaySigned("khoa-thu", time, s, b, (at + late) * 1000);
    expect(check(`${at}`, sig(raw), raw)).toBe(true);
    expect(check(`${at}`, sig(raw), raw, 299)).toBe(true);
    expect(check(`${at}`, sig(raw), raw, 301)).toBe(false);
    expect(check(`${at}`, sig(raw), raw, -301)).toBe(false);
    const tidy = Buffer.from(JSON.stringify(JSON.parse(raw.toString())));
    expect(check(`${at}`, sig(raw), tidy)).toBe(false);
    expect(check(`${at}`, sig(raw).slice(7), raw)).toBe(false);
    expect(check(`${at}`, null, raw)).toBe(false);
    expect(check(` ${at}`, sig(raw), raw)).toBe(false);
  });

  it("chỉ tài khoản VietinBank nối SePay mới thêm chữ SEVQR, dài nhất vẫn vừa 25 ký tự", () => {
    expect(memoLead("SEPAY", "970415")).toBe("SEVQR ");
    expect(memoLead("SEPAY", "970436")).toBe("");
    expect(memoLead("PAY2S", "970415")).toBe("");
    const memo = transferMemo("SEVQR " + memoPrefix("ABCDEFGHIJ"), "DH-000123");
    expect(memo).toBe("SEVQR ABCDEFGHIJDH000123");
    expect(memoCodes(memo, ["ABCDEFGHIJ"])).toHaveLength(1);
  });

  it("SePay chỉ nhắc nhập tài khoản ảo với ngân hàng không báo tiền vào số chính", () => {
    expect(virtualOnly("SEPAY", "970436")).toBe("Vietcombank");
    expect(virtualOnly("SEPAY", "970418")).toContain("BIDV cá nhân");
    expect(virtualOnly("SEPAY", "970422")).toBeNull();
    expect(virtualOnly("PAY2S", "970436")).toBeNull();
  });

  it("hai câu nội dung của cùng lần chuyển giống nhau ở mã đơn, khác đơn thì khác", () => {
    const key = (memo: string) => memoKey(memo, CN);
    expect(key("SEVQR CN1DH000001")).toBe(key("MBVCB.99.CN1DH000001.CT tu 01"));
    expect(key("CN1DH000001")).not.toBe(key("CN2DH000001"));
    expect(key("Nguyễn A  chuyển tiền")).toBe(key("NGUYEN A CHUYEN TIEN"));
    expect(key("Nguyen A chuyen tien")).not.toBe(key("Tran B chuyen tien"));
  });
});
