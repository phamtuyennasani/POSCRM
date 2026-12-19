import { describe, expect, it } from "vitest";
import { formatMoney, formatVnd } from "@/lib/format";
import {
  add,
  allocate,
  mulRatio,
  percentOf,
  roundTo,
  splitEven,
  sub,
  sum,
  MoneyError,
} from "@/lib/money";
import { lineAmount, milliToDecimalString, toMilli, QuantityError } from "@/lib/quantity";

// T0.1 Tiền: cộng, trừ, nhân số lượng lẻ, làm tròn; không bao giờ ra số lẻ đồng
describe("T0.1 thư viện tiền", () => {
  it("phiếu lương không ghi âm 0đ và vẫn hiển thị khoản trừ thực tế", () => {
    expect(formatMoney(-0)).toBe("0");
    expect(formatVnd(-0)).toBe("0đ");
    expect(formatVnd(-15000)).toBe("-15.000đ");
  });

  it("cộng trừ số nguyên", () => {
    expect(add(360_000, 125_000)).toBe(485_000);
    expect(sub(485_000, 100)).toBe(484_900);
    expect(sum([360_000, 432_000, 125_000, 65_000])).toBe(982_000);
  });

  it("từ chối số lẻ đồng", () => {
    expect(() => add(1.5, 1)).toThrow(MoneyError);
    expect(() => sum([1, 2.2])).toThrow(MoneyError);
  });

  it("nhân với số lượng lẻ theo cân, làm tròn tới đồng", () => {
    expect(lineAmount(320_000, toMilli("1.35"))).toBe(432_000);
    expect(lineAmount(650_000, toMilli("1,2"))).toBe(780_000);
    expect(lineAmount(333, toMilli("0.5"))).toBe(167); // 166,5 → 167
    expect(lineAmount(999_999, toMilli("0.001"))).toBe(1_000); // 999,999 → 1000
  });

  it("phần trăm và tỷ lệ luôn ra số nguyên", () => {
    expect(percentOf(982_000, 5)).toBe(49_100);
    expect(percentOf(394_000, 5)).toBe(19_700);
    expect(percentOf(1_001, 7.5)).toBe(75); // 75,075
    expect(mulRatio(906_100, 8, 108)).toBe(67_119); // thuế 8% đã gồm trong giá
    expect(mulRatio(125_000, 10, 110)).toBe(11_364);
    for (let i = 0; i < 2000; i++) {
      const amount = Math.floor(Math.random() * 10_000_000);
      const pct = Math.floor(Math.random() * 10000) / 100;
      expect(Number.isInteger(percentOf(amount, pct))).toBe(true);
    }
  });

  it("làm tròn tới bội số", () => {
    expect(roundTo(1_031_100, 1000)).toBe(1_031_000);
    expect(roundTo(413_700, 1000)).toBe(414_000);
    expect(roundTo(413_500, 1000)).toBe(414_000);
    expect(roundTo(413_100, 1000, "up")).toBe(414_000);
    expect(roundTo(413_900, 1000, "down")).toBe(413_000);
    expect(roundTo(413_123, 1)).toBe(413_123);
  });

  it("chia đều và phân bổ giữ nguyên tổng", () => {
    expect(splitEven(1_031_000, 3)).toEqual([343_667, 343_667, 343_666]);
    for (let i = 0; i < 500; i++) {
      const amount = Math.floor(Math.random() * 5_000_000);
      const n = 1 + Math.floor(Math.random() * 12);
      expect(sum(splitEven(amount, n))).toBe(amount);
      const weights = Array.from({ length: n }, () => Math.floor(Math.random() * 1000));
      expect(sum(allocate(amount, weights))).toBe(amount);
    }
  });
});

describe("số lượng DECIMAL(10,3)", () => {
  it("đọc và ghi đúng", () => {
    expect(toMilli("1.35")).toBe(1350);
    expect(toMilli(2)).toBe(2000);
    expect(toMilli("0,125")).toBe(125);
    expect(milliToDecimalString(1350)).toBe("1.350");
    expect(milliToDecimalString(5)).toBe("0.005");
  });
  it("từ chối quá 3 chữ số thập phân", () => {
    expect(() => toMilli("1.2345")).toThrow(QuantityError);
    expect(() => toMilli("abc")).toThrow(QuantityError);
  });
});
