import { describe, expect, it } from "vitest";
import {
  priceOrder,
  resolveTaxRate,
  taxRateLabel,
  type PricingSettings,
} from "@/modules/orders/pricing";
import { toMilli } from "@/lib/quantity";

const included: PricingSettings = {
  taxMethod: "DEDUCTION",
  pricesIncludeTax: true,
  roundingStep: 0,
  roundingMode: "nearest",
};

describe("T1A.1 tính tiền: món thường, topping, giảm giá món, số lượng lẻ theo cân", () => {
  it("cộng đúng từng dòng", () => {
    const r = priceOrder({
      settings: included,
      lines: [
        { id: "lau", unitPrice: 360000, quantity: toMilli(2), taxRateBp: 800 },
        // Trà đào 45.000 + topping 8.000, 3 ly, giảm 10.000 cả dòng
        {
          id: "tra",
          unitPrice: 45000,
          modifierTotal: 8000,
          quantity: toMilli(3),
          discount: 10000,
          taxRateBp: 800,
        },
        // Cá theo cân 450.000/kg × 1,35kg = 607.500
        { id: "ca", unitPrice: 450000, quantity: toMilli("1.35"), taxRateBp: 800 },
        // Món theo cân lẻ đồng: 333.333/kg × 1,234kg = 411.332,9 → 411.333
        { id: "le", unitPrice: 333333, quantity: toMilli("1.234"), taxRateBp: 800 },
      ],
    });
    const amount = Object.fromEntries(r.lines.map((l) => [l.id, l.amount]));
    expect(amount).toEqual({ lau: 720000, tra: 149000, ca: 607500, le: 411333 });
    expect(r.itemsTotal).toBe(720000 + 149000 + 607500 + 411333);
    expect(Number.isInteger(r.total)).toBe(true);
    expect(r.total).toBe(r.itemsTotal); // giá đã gồm thuế, không làm tròn
  });

  it("dòng đã hủy hoặc chờ xác nhận không tính tiền; kiểm đồ trừ số trả lại", () => {
    const r = priceOrder({
      settings: included,
      lines: [
        {
          id: "bia",
          unitPrice: 25000,
          quantity: toMilli(5),
          returnedQty: toMilli(2),
          taxRateBp: 1000,
        },
        { id: "huy", unitPrice: 99000, quantity: toMilli(1), taxRateBp: 800, counted: false },
      ],
    });
    expect(r.itemsTotal).toBe(75000);
  });

  it("giảm giá dòng không vượt quá thành tiền", () => {
    const r = priceOrder({
      settings: included,
      lines: [{ id: "a", unitPrice: 10000, quantity: 1000, discount: 50000, taxRateBp: 800 }],
    });
    expect(r.itemsTotal).toBe(0);
  });

  it("1B.2.2 giảm giá dòng theo %: tính trên số lượng còn lại sau kiểm đồ, bỏ qua số tiền cũ", () => {
    const r = priceOrder({
      settings: included,
      lines: [
        {
          id: "a",
          unitPrice: 165000,
          quantity: toMilli(3),
          returnedQty: toMilli(1),
          discount: 99999,
          discountRate: 1000,
          taxRateBp: 800,
        },
      ],
    });
    expect(r.lines[0]).toEqual({ id: "a", gross: 330000, discount: 33000, amount: 297000 });
    expect(r.itemsTotal).toBe(297000);
  });
});

describe("T1A.2 tính tiền combo: dòng cha mang giá, dòng con giá 0", () => {
  it("tổng bằng giá combo", () => {
    const r = priceOrder({
      settings: included,
      lines: [
        { id: "combo", unitPrice: 899000, quantity: toMilli(1), taxRateBp: 800 },
        { id: "con1", unitPrice: 0, quantity: toMilli(1), taxRateBp: 800 },
        { id: "con2", unitPrice: 0, quantity: toMilli(4), taxRateBp: 800 },
      ],
    });
    expect(r.itemsTotal).toBe(899000);
    expect(r.total).toBe(899000);
  });
});

describe("Tính tiền đủ các bước (KE-HOACH 5.3)", () => {
  it("giảm giá món, giảm giá đơn, hai khoản thu khác, thuế cộng thêm, làm tròn", () => {
    const r = priceOrder({
      settings: {
        taxMethod: "DEDUCTION",
        pricesIncludeTax: false,
        roundingStep: 1000,
        roundingMode: "nearest",
      },
      lines: [
        { id: "a", unitPrice: 100000, quantity: toMilli(2), discount: 20000, taxRateBp: 800 }, // 180.000
        { id: "b", unitPrice: 50000, quantity: toMilli(1), taxRateBp: 1000 }, // 50.000
      ],
      orderDiscount: { type: "PERCENT", value: 1000 }, // 10% của 230.000 = 23.000
      surcharges: [
        { name: "Phí phục vụ", type: "PERCENT", value: 500, taxRateBp: 800 }, // 5% của 207.000 = 10.350
        { name: "Phụ thu lễ", type: "AMOUNT", value: 15000, taxRateBp: 800 },
      ],
    });
    expect(r.itemsTotal).toBe(230000);
    expect(r.orderDiscount).toBe(23000);
    expect(r.surcharges.map((s) => s.amount)).toEqual([10350, 15000]);
    // Giảm giá đơn chia theo tỷ lệ: 8% có 180.000, 10% có 50.000 → 18.000 và 5.000
    const b8 = r.taxBuckets.find((b) => b.rateBp === 800)!;
    const b10 = r.taxBuckets.find((b) => b.rateBp === 1000)!;
    expect(b8.base).toBe(180000 - 18000 + 10350 + 15000); // 187.350
    expect(b8.tax).toBe(14988);
    expect(b10.base).toBe(45000);
    expect(b10.tax).toBe(4500);
    expect(r.taxTotal).toBe(r.taxBuckets.reduce((s, b) => s + b.tax, 0));
    expect(r.taxAdded).toBe(19488);
    expect(r.subtotalBeforeRounding).toBe(230000 - 23000 + 25350 + 19488); // 251.838
    expect(r.total).toBe(252000);
    expect(r.rounding).toBe(162);
  });

  it("giá đã gồm thuế: tiền thuế = gộp × r ÷ (1 + r), không cộng thêm vào tổng", () => {
    const r = priceOrder({
      settings: included,
      lines: [{ id: "a", unitPrice: 108000, quantity: 1000, taxRateBp: 800 }],
    });
    expect(r.taxBuckets[0]).toMatchObject({ gross: 108000, base: 100000, tax: 8000 });
    expect(r.taxAdded).toBe(0);
    expect(r.total).toBe(108000);
  });

  it("phương pháp trực tiếp: không tách dòng thuế", () => {
    const r = priceOrder({
      settings: { ...included, taxMethod: "DIRECT" },
      lines: [{ id: "a", unitPrice: 108000, quantity: 1000, taxRateBp: 800 }],
    });
    expect(r.taxTotal).toBe(0);
    expect(r.total).toBe(108000);
  });

  it("giảm giá số tiền không vượt tiền hàng", () => {
    const r = priceOrder({
      settings: included,
      lines: [{ id: "a", unitPrice: 50000, quantity: 1000, taxRateBp: 800 }],
      orderDiscount: { type: "AMOUNT", value: 80000 },
    });
    expect(r.orderDiscount).toBe(50000);
    expect(r.total).toBe(0);
  });
});

describe("Thuế suất chụp lúc gọi món", () => {
  const defaults = { rateBp: 800, rateAfterBp: 1000, switchDay: "2027-01-01" };
  it("thuế suất chung đổi theo ngày; bia rượu luôn 10%; mức riêng giữ nguyên", () => {
    expect(
      resolveTaxRate({ taxRate: "DEFAULT", alcoholTobacco: false }, defaults, "2026-12-31"),
    ).toBe(800);
    expect(
      resolveTaxRate({ taxRate: "DEFAULT", alcoholTobacco: false }, defaults, "2027-01-01"),
    ).toBe(1000);
    expect(resolveTaxRate({ taxRate: "R8", alcoholTobacco: true }, defaults, "2026-12-14")).toBe(
      1000,
    );
    expect(resolveTaxRate({ taxRate: "R5", alcoholTobacco: false }, defaults, "2027-06-01")).toBe(
      500,
    );
    expect(
      resolveTaxRate({ taxRate: "EXEMPT", alcoholTobacco: false }, defaults, "2027-06-01"),
    ).toBeNull();
    expect(taxRateLabel(800)).toBe("8%");
    expect(taxRateLabel(null)).toBe("KCT");
  });
});
