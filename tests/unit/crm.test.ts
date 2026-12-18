import { describe, it, expect } from "vitest";
import {
  calculate,
  choiceSchema,
  promoSchema,
  type Campaign,
  type Context,
  type Rule,
} from "@/modules/crm/discounts";
import type { PriceInput } from "@/modules/orders/pricing";
const a = "A".repeat(26),
  b = "B".repeat(26);
function run(
  r: Partial<Rule>,
  qty = 2,
  extra: Partial<Campaign> = {},
  more: Campaign[] = [],
  ctx: Partial<Context> = {},
) {
  const input: PriceInput = {
    settings: {
      taxMethod: "DEDUCTION",
      pricesIncludeTax: true,
      roundingStep: 0,
      roundingMode: "nearest",
    },
    lines: [
      { id: a, quantity: 1000 * qty, unitPrice: 50000, taxRateBp: 800 },
      { id: b, quantity: 1000, unitPrice: 10000, taxRateBp: 1000 },
    ],
  };
  const c: Context = {
    day: "2026-12-18",
    minutes: 18 * 60,
    channel: "DINE_IN",
    items: [a, b].map((id) => ({ id, productId: id, categoryId: id })),
    customer: null,
    ...ctx,
  };
  const promo = { ...make(r), ...extra };
  return calculate(input, c, [promo, ...more], choiceSchema.parse({})).price.total;
}
function make(rule: Partial<Rule>): Campaign {
  return {
    ...promoSchema.parse({ name: "Ưu đãi", rule: { kind: "ORDER", value: 10, ...rule } }),
    id: a,
    used: 0,
    spent: 0,
  };
}
describe("T3.4 bốn hình thức khuyến mại", () => {
  it.each([1, 2, 3, 4, 5])("giảm đơn %i phần", (q) =>
    expect(run({}, q)).toBe((q * 50000 + 10000) * 0.9),
  );
  it.each([1, 2, 3, 4, 5])("theo giá trị %i phần", (q) =>
    expect(run({ kind: "VALUE", threshold: 110000, mode: "AMOUNT", value: 30000 }, q)).toBe(
      q * 50000 + 10000 - (q >= 2 ? 30000 : 0),
    ),
  );
  it.each([1, 2, 3, 4, 5])("mua tặng theo nhóm %i phần", (q) =>
    expect(run({ kind: "BUY", categories: [a], buy: 2, gifts: [b], value: 100 }, q)).toBe(
      q * 50000 + (q < 2 ? 10000 : 0),
    ),
  );
  it.each([1, 2, 3, 4, 5])("đồng giá %i phần", (q) =>
    expect(run({ kind: "FIXED", products: [a], value: 19000 }, q)).toBe(q * 19000 + 10000),
  );
  it("không tự tặng chính suất mua", () =>
    expect(run({ kind: "BUY", products: [a], buy: 2, gifts: [a], value: 100 })).toBe(110000));
  it("T3.5 chỉ gộp khi cả hai cho phép", () => {
    const second = { ...make({}), id: b, stack: true };
    expect(run({}, 2, {}, [second])).toBe(99000);
    expect(run({}, 2, { stack: true }, [second])).toBe(89100);
  });
  it("T3.6 chạm ngưỡng ngân sách và số lần", () => {
    expect(run({}, 2, { budget: 11000 })).toBe(99000);
    expect(run({}, 2, { budget: 11000, spent: 1 })).toBe(110000);
    expect(
      run({}, 2, { perCustomer: 1, used: 1 }, [], {
        customer: { birthday: null, groupIds: [], tier: null },
      }),
    ).toBe(110000);
  });
  it("khung giờ qua đêm, ngày sinh, nhóm và hạng", () => {
    const r = {
      birthday: true,
      groupId: b,
      tierId: a,
      start: "18:00",
      end: "02:00",
      weekdays: [5],
    };
    const customer = {
      birthday: "1990-12-18",
      groupIds: [b],
      tier: { id: a, name: "Vàng", discountBp: 0 },
    };
    expect(run(r, 2, {}, [], { customer })).toBe(99000);
    expect(run(r, 2, {}, [], { customer, minutes: 120 })).toBe(110000);
    expect(run(r)).toBe(110000);
  });
});
