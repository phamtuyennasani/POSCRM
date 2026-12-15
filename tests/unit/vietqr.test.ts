import { describe, expect, it } from "vitest";
import {
  buildVietQr,
  crc16,
  parseVietQr,
  transferContent,
  validateVietQrInput,
} from "@/modules/payments/vietqr";
import { splitShares } from "@/modules/payments/split";
import { paymentLabel } from "@/modules/payments/labels";

// T1B.13 mã VietQR (1B.3.5) và chia đều theo đầu người (1B.3.7)

describe("T1B.13 mã VietQR", () => {
  it("CRC16 đúng chuẩn CCITT-FALSE", () => {
    // Giá trị kiểm tra chuẩn của CRC-16/CCITT-FALSE cho chuỗi "123456789"
    expect(crc16("123456789")).toBe("29B1");
  });

  it("giải mã lại ra đúng ngân hàng, số tài khoản, số tiền, nội dung; mã kiểm tra khớp", () => {
    const payload = buildVietQr({
      bin: "970436",
      accountNo: "0071000123456",
      amount: 1275750,
      content: "DH-000123",
    });
    const d = parseVietQr(payload);
    expect(d).toMatchObject({
      guid: "A000000727",
      service: "QRIBFTTA",
      bin: "970436",
      accountNo: "0071000123456",
      amount: 1275750,
      currency: "704",
      country: "VN",
      content: "DH000123",
      dynamic: true,
      crcOk: true,
    });
    expect(payload.startsWith("000201010212")).toBe(true);
  });

  it("sửa một ký tự thì mã kiểm tra báo sai", () => {
    const payload = buildVietQr({ bin: "970422", accountNo: "123456789", amount: 50000 });
    const tampered = payload.replace("540550000", "540590000");
    expect(tampered).not.toBe(payload);
    expect(parseVietQr(tampered).crcOk).toBe(false);
  });

  it("không có số tiền là mã tĩnh, khách tự nhập", () => {
    const d = parseVietQr(buildVietQr({ bin: "970422", accountNo: "123456789" }));
    expect(d.amount).toBeNull();
    expect(d.dynamic).toBe(false);
    expect(d.crcOk).toBe(true);
  });

  it("nội dung chuyển khoản bỏ dấu, bỏ ký tự lạ, tối đa 25 ký tự", () => {
    expect(transferContent("Đơn DH-000123")).toBe("DON DH000123");
    expect(transferContent("x".repeat(40))).toHaveLength(25);
  });

  it("từ chối số tài khoản, mã ngân hàng, số tiền sai", () => {
    expect(validateVietQrInput({ bin: "97043", accountNo: "123456" })).toMatch(/BIN/);
    expect(validateVietQrInput({ bin: "970436", accountNo: "12-34" })).toMatch(/Số tài khoản/);
    expect(validateVietQrInput({ bin: "970436", accountNo: "123456", amount: 0 })).toMatch(
      /Số tiền/,
    );
    expect(() => buildVietQr({ bin: "970436", accountNo: "123", amount: 1000 })).toThrow();
  });
});

describe("1B.3.7 chia đều theo đầu người", () => {
  it("mỗi phần làm tròn lên 1.000đ, người cuối trả phần còn lại, tổng đúng", () => {
    const shares = splitShares(1275750, 4);
    expect(shares).toEqual([319000, 319000, 319000, 318750]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(1275750);
  });

  it("chia hết thì các phần bằng nhau; một người trả cả", () => {
    expect(splitShares(900000, 3)).toEqual([300000, 300000, 300000]);
    expect(splitShares(123456, 1)).toEqual([123456]);
  });

  it("số tiền nhỏ không đủ làm tròn thì chia từng đồng, tổng vẫn đúng", () => {
    const shares = splitShares(2500, 4);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(2500);
    expect(shares.every((s) => s > 0)).toBe(true);
  });
});

describe("tên khoản thu", () => {
  it("thẻ ghi loại thẻ và 4 số cuối; hình thức khác giữ tên", () => {
    expect(
      paymentLabel({ methodName: "Thẻ", kind: "CARD", cardType: "Visa", cardLast4: "1234" }),
    ).toBe("Thẻ Visa ·1234");
    expect(paymentLabel({ methodName: "Thẻ", kind: "CARD", cardType: "Thẻ khác" })).toBe("Thẻ");
    expect(paymentLabel({ methodName: "Tiền mặt", kind: "CASH" })).toBe("Tiền mặt");
  });
});
