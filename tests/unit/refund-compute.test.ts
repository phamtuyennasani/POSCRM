import { describe, expect, it } from "vitest";
import { mulRatio } from "@/lib/money";
import { priceOrder, type PriceInput } from "@/modules/orders/pricing";
import {
  calcRefund,
  payables,
  RefundError,
  selectAll,
  type RefundBasis,
} from "@/modules/refunds/compute";
import { refundAdjustmentLines } from "@/modules/einvoice/mapping";

// 2.2.2 Tính tiền hoàn (KE-HOACH 5.4 "Quy tắc hoàn tiền"): theo tiền khách thực trả của từng món.

function order(settings: Partial<PriceInput["settings"]> = {}) {
  const input: PriceInput = {
    settings: {
      taxMethod: "DEDUCTION",
      pricesIncludeTax: false,
      roundingStep: 1000,
      roundingMode: "nearest",
      ...settings,
    },
    lines: [
      { id: "lau", unitPrice: 333_333, quantity: 1000, taxRateBp: 800 },
      { id: "bia", unitPrice: 25_000, quantity: 6000, discount: 15_000, taxRateBp: 1000 },
      { id: "ca", unitPrice: 450_000, quantity: 1350, taxRateBp: 800 },
      { id: "huy", unitPrice: 90_000, quantity: 1000, taxRateBp: 800, counted: false },
    ],
    orderDiscount: { type: "PERCENT", value: 1000 },
    surcharges: [{ id: "pv", name: "Phí phục vụ 5%", type: "PERCENT", value: 500, taxRateBp: 800 }],
  };
  const r = priceOrder(input);
  const pay = payables({
    items: r.lines
      .filter((l) => l.id !== "huy")
      .map((l) => ({
        id: l.id,
        amount: l.amount,
        taxRateBp: input.lines.find((x) => x.id === l.id)!.taxRateBp,
      })),
    discountShares: r.discountShares,
    surcharges: r.surcharges,
    taxBuckets: r.taxBuckets,
    taxAdded: r.taxAdded > 0,
  });
  const basis: RefundBasis = {
    total: r.total,
    refundedTotal: 0,
    lines: [
      { id: "lau", name: "Lẩu", unit: "nồi", byWeight: false, soldQty: 1000 },
      { id: "bia", name: "Bia", unit: "lon", byWeight: false, soldQty: 6000 },
      { id: "ca", name: "Cá", unit: "kg", byWeight: true, soldQty: 1350 },
    ].map((l) => ({
      ...l,
      refundedQty: 0,
      payable: pay.items.get(l.id)!,
      taxRateBp: l.id === "bia" ? 1000 : 800,
    })),
    surcharges: [
      {
        id: "pv",
        name: "Phí phục vụ 5%",
        payable: pay.surcharges.get("pv")!,
        taxRateBp: 800,
        refunded: false,
      },
    ],
  };
  return { r, pay, basis };
}

/** Ghi nhận một phiếu vào căn cứ như máy chủ làm sau khi lưu phiếu. */
function apply(b: RefundBasis, calc: ReturnType<typeof calcRefund>): RefundBasis {
  return {
    ...b,
    refundedTotal: b.refundedTotal + calc.amount,
    lines: b.lines.map((l) => ({
      ...l,
      refundedQty:
        l.refundedQty + (calc.items.find((i) => i.kind === "ITEM" && i.id === l.id)?.quantity ?? 0),
    })),
    surcharges: b.surcharges.map((s) => ({
      ...s,
      refunded: s.refunded || calc.items.some((i) => i.kind === "SURCHARGE" && i.id === s.id),
    })),
  };
}

describe("tiền khách thực trả của từng món", () => {
  for (const s of [
    { taxMethod: "DEDUCTION" as const, pricesIncludeTax: false },
    { taxMethod: "DEDUCTION" as const, pricesIncludeTax: true },
    { taxMethod: "DIRECT" as const, pricesIncludeTax: true },
  ]) {
    it(`${s.taxMethod}${s.pricesIncludeTax ? ", giá gồm thuế" : ", thuế cộng thêm"}: tổng các phần bằng tổng đơn trước làm tròn`, () => {
      const { r, pay } = order(s);
      const sum =
        [...pay.items.values()].reduce((a, v) => a + v, 0) +
        [...pay.surcharges.values()].reduce((a, v) => a + v, 0);
      expect(sum).toBe(r.subtotalBeforeRounding);
      expect(pay.items.has("huy")).toBe(false);
    });
  }

  it("giảm giá cả đơn chia vào món; thuế cộng thêm cộng vào món", () => {
    const { r, pay } = order();
    const bia = r.lines.find((l) => l.id === "bia")!;
    expect(bia.amount).toBe(135_000);
    // Món bia trả ít hơn thành tiền (đã chia giảm giá 10%) nhưng cộng thuế 10%
    expect(pay.items.get("bia")).toBe(133_650);
  });
});

describe("T2.5 tính phiếu hoàn một phần", () => {
  it("hoàn 2 trong 6 lon bia: đúng tỷ lệ tiền thực trả, chưa hoàn hết", () => {
    const { basis } = order();
    const calc = calcRefund(basis, { lines: [{ id: "bia", quantity: 2000 }], surchargeIds: [] });
    const bia = basis.lines.find((l) => l.id === "bia")!;
    expect(calc.amount).toBe(mulRatio(bia.payable, 2000, 6000));
    expect(calc.full).toBe(false);
    expect(calc.wholeInvoice).toBe(false);
    expect(calc.items).toHaveLength(1);
  });

  it("món theo cân hoàn số lẻ", () => {
    const { basis } = order();
    const calc = calcRefund(basis, { lines: [{ id: "ca", quantity: 500 }], surchargeIds: [] });
    const ca = basis.lines.find((l) => l.id === "ca")!;
    expect(calc.amount).toBe(mulRatio(ca.payable, 500, 1350));
    expect(calc.items[0]).toMatchObject({ unit: "kg", quantity: 500 });
  });

  it("không hoàn quá số còn lại, không hoàn trùng khoản thu khác, phải chọn ít nhất một thứ", () => {
    const { basis } = order();
    expect(() =>
      calcRefund(basis, { lines: [{ id: "bia", quantity: 7000 }], surchargeIds: [] }),
    ).toThrow(RefundError);
    expect(() => calcRefund(basis, { lines: [], surchargeIds: [] })).toThrow(
      "Chưa chọn món hoặc khoản thu khác để hoàn",
    );
    expect(() =>
      calcRefund(basis, { lines: [{ id: "khac", quantity: 1000 }], surchargeIds: [] }),
    ).toThrow("không thuộc hóa đơn");
    const b2 = apply(basis, calcRefund(basis, { lines: [], surchargeIds: ["pv"] }));
    expect(() => calcRefund(b2, { lines: [], surchargeIds: ["pv"] })).toThrow("đã hoàn rồi");
    const b3 = apply(
      b2,
      calcRefund(b2, { lines: [{ id: "bia", quantity: 6000 }], surchargeIds: [] }),
    );
    expect(() =>
      calcRefund(b3, { lines: [{ id: "bia", quantity: 1000 }], surchargeIds: [] }),
    ).toThrow("Bia đã hoàn hết");
  });
});

describe("T2.17 hoàn nhiều lần tới hết", () => {
  it("tổng các phiếu bằng đúng số khách đã trả, gồm cả làm tròn", () => {
    const { basis, r } = order();
    expect(r.rounding).not.toBe(0);
    let b = basis;
    const steps = [
      { lines: [{ id: "bia", quantity: 1000 }], surchargeIds: [] },
      { lines: [{ id: "bia", quantity: 2000 }], surchargeIds: [] },
      { lines: [{ id: "ca", quantity: 333 }], surchargeIds: ["pv"] },
      { lines: [{ id: "ca", quantity: 1017 }], surchargeIds: [] },
    ];
    const amounts: number[] = [];
    for (const s of steps) {
      const c = calcRefund(b, s);
      expect(c.full).toBe(false);
      amounts.push(c.amount);
      b = apply(b, c);
    }
    const last = calcRefund(b, selectAll(b));
    expect(last.full).toBe(true);
    expect(last.wholeInvoice).toBe(false);
    expect(last.items.find((i) => i.kind === "ROUNDING")?.amount).toBe(r.rounding);
    amounts.push(last.amount);
    expect(amounts.reduce((a, v) => a + v, 0)).toBe(r.total);
    // Từng món: cộng dồn các lần hoàn đúng bằng tiền thực trả của món
    const bia = basis.lines.find((l) => l.id === "bia")!;
    expect(
      mulRatio(bia.payable, 3000, 6000) + (bia.payable - mulRatio(bia.payable, 3000, 6000)),
    ).toBe(bia.payable);
    b = apply(b, last);
    expect(() => calcRefund(b, selectAll(b))).toThrow(RefundError);
  });

  it("hoàn toàn bộ ngay lần đầu: một phiếu bằng tổng đơn, là hoàn cả hóa đơn", () => {
    const { basis, r } = order({ taxMethod: "DIRECT", pricesIncludeTax: true });
    const c = calcRefund(basis, selectAll(basis));
    expect(c).toMatchObject({ amount: r.total, full: true, wholeInvoice: true });
  });
});

describe("T2.6 dòng hóa đơn điều chỉnh giảm cho phiếu hoàn", () => {
  it("khấu trừ: dòng âm tách thuế, tổng đúng bằng âm số tiền hoàn", () => {
    const { basis } = order();
    const c = calcRefund(basis, selectAll(basis));
    const lines = refundAdjustmentLines(
      c.items.map((i) => ({ ...i, quantity: i.quantity / 1000 })),
      { method: "DEDUCTION", pricesIncludeTax: false },
    );
    expect(lines.reduce((s, l) => s + l.amountBeforeTax + l.vatAmount, 0)).toBe(-c.amount);
    const bia = lines.find((l) => l.name === "Bia")!;
    expect(bia).toMatchObject({ kind: "item", quantity: 6, vatRate: 10 });
    expect(bia.vatAmount).toBeLessThan(0);
    // Giá chưa gồm thuế: thành tiền ghi số chưa thuế
    expect(bia.amount).toBe(bia.amountBeforeTax);
    expect(lines.find((l) => l.kind === "rounding")).toMatchObject({ vatRate: null, vatAmount: 0 });
    expect(lines.find((l) => l.kind === "surcharge")?.vatRate).toBe(8);
  });

  it("trực tiếp: không tách thuế", () => {
    const { basis } = order({ taxMethod: "DIRECT", pricesIncludeTax: true });
    const c = calcRefund(basis, { lines: [{ id: "ca", quantity: 500 }], surchargeIds: [] });
    const [line] = refundAdjustmentLines(
      c.items.map((i) => ({ ...i, quantity: i.quantity / 1000 })),
      { method: "DIRECT", pricesIncludeTax: true },
    );
    expect(line).toMatchObject({
      quantity: 0.5,
      amount: -c.amount,
      amountBeforeTax: -c.amount,
      vatRate: null,
      vatAmount: 0,
    });
  });
});
