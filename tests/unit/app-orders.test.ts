import { describe, expect, it } from "vitest";
import {
  appCodeSchema,
  normalizeAppCode,
  receivableOf,
  refundReceivable,
} from "@/modules/app-orders/shared";
import { appOrderName, awayOrderName } from "@/modules/orders/label";

// Đơn từ app giao đồ ăn (2.7): mã đơn, tên đơn, phép tính số phải nhận.

describe("mã đơn app", () => {
  it("bỏ dấu #, khoảng trắng thừa, viết hoa nên gõ kiểu nào cũng ra một mã", () => {
    for (const v of ["GF-123", " gf-123 ", "#gf-123", "# GF-123"])
      expect(normalizeAppCode(v)).toBe("GF-123");
    expect(normalizeAppCode("a  1   b")).toBe("A 1 B");
  });

  it("trống hoặc dài quá 50 ký tự thì báo", () => {
    expect(appCodeSchema.safeParse(" # ").success).toBe(false);
    expect(appCodeSchema.safeParse("X".repeat(51)).success).toBe(false);
    expect(appCodeSchema.parse("x".repeat(50))).toBe("X".repeat(50));
  });
});

describe("tên đơn", () => {
  const base = { code: "DH-000012", type: "DELIVERY", queueNumber: null };
  it("đơn app ghi tên app và mã; đơn mang về ghi số thứ tự", () => {
    const app = { ...base, channelName: "GrabFood", appOrderCode: "GF-123" };
    expect(awayOrderName(app)).toBe("GrabFood · GF-123");
    expect(appOrderName(app)).toBe("GrabFood · GF-123");
    expect(appOrderName({ channelName: null, appOrderCode: null })).toBeNull();
    expect(awayOrderName({ ...base, type: "TAKEAWAY", queueNumber: 7 })).toBe("Mang về #7");
    expect(awayOrderName({ ...base, type: "TAKEAWAY" })).toBe("Mang về DH-000012");
    expect(awayOrderName(base)).toBe("Giao đi DH-000012");
  });
});

describe("phải nhận từ app", () => {
  it("tiền app đối soát trừ chiết khấu, trừ phí mỗi đơn", () => {
    expect(receivableOf(200_000, { commissionBp: 2500, feePerOrder: 0 })).toEqual({
      amount: 200_000,
      commission: 50_000,
      fee: 0,
      net: 150_000,
    });
    expect(receivableOf(150_000, { commissionBp: 2200, feePerOrder: 2000 }).net).toBe(115_000);
  });

  it("chiết khấu lẻ làm tròn tới đồng; không có tiền qua app thì không tính phí", () => {
    expect(receivableOf(45_333, { commissionBp: 2250, feePerOrder: 0 }).commission).toBe(10_200);
    expect(receivableOf(0, { commissionBp: 2500, feePerOrder: 2000 })).toEqual({
      amount: 0,
      commission: 0,
      fee: 0,
      net: 0,
    });
  });

  it("hoàn nhiều lần: cộng mọi dòng ra đúng số phải nhận trên phần còn lại, hoàn hết thì về 0", () => {
    const terms = { commissionBp: 2333, feePerOrder: 3000 };
    const total = 187_500;
    const lines = [receivableOf(total, terms)];
    let left = total;
    for (const refund of [33_333, 1, 54_166]) {
      lines.push(refundReceivable(left, refund, terms));
      left -= refund;
      const sum = (k: "amount" | "commission" | "fee" | "net") =>
        lines.reduce((s, l) => s + l[k], 0);
      expect({
        amount: sum("amount"),
        commission: sum("commission"),
        fee: sum("fee"),
        net: sum("net"),
      }).toEqual(receivableOf(left, terms));
    }
    lines.push(refundReceivable(left, left, terms));
    expect(lines.reduce((s, l) => s + l.net, 0)).toBe(0);
    expect(lines.reduce((s, l) => s + l.fee, 0)).toBe(0);
  });
});
