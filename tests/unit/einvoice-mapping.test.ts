import { describe, expect, it } from "vitest";
import { priceOrder, type PriceInput, type PricingSettings } from "@/modules/orders/pricing";
import { toMilli } from "@/lib/quantity";
import { mapToEInvoice, type MapInput } from "@/modules/einvoice/mapping";
import { EInvoiceDataError, isDataError, type EInvoiceInput } from "@/modules/einvoice/provider";
import { deadlineState, deadlineText, einvoiceDeadline } from "@/modules/einvoice/deadline";

// T2.1 (phần hàm thuần): dữ liệu hóa đơn điện tử khớp từng dòng và tổng tiền của đơn (2.1.2).

const seller = { name: "Nhà hàng Thử", taxCode: "0101234567", address: "1 Lê Lợi, Hà Nội" };

const ITEMS = [
  { id: "lau", name: "Lẩu thái", unit: "nồi", unitPrice: 333_333, qty: "1", rate: 800 },
  {
    id: "tra",
    name: "Trà đào",
    unit: "ly",
    unitPrice: 45_000,
    mod: 8_000,
    qty: "3",
    rate: 800,
    discount: 10_000,
  },
  { id: "ca", name: "Cá chẽm", unit: "kg", unitPrice: 450_000, qty: "1.35", rate: 800 },
  {
    id: "bia",
    name: "Bia lon",
    unit: "lon",
    unitPrice: 25_000,
    qty: "7",
    returned: "2",
    rate: 1000,
  },
  { id: "khan", name: "Khăn lạnh", unit: "cái", unitPrice: 2_000, qty: "3", rate: null },
] as const;

function build(settings: PricingSettings, extra: Partial<PriceInput> = {}): MapInput {
  const price = priceOrder({
    settings,
    lines: ITEMS.map((i) => ({
      id: i.id,
      unitPrice: i.unitPrice,
      modifierTotal: "mod" in i ? i.mod : 0,
      quantity: toMilli(i.qty),
      returnedQty: "returned" in i ? toMilli(i.returned) : 0,
      discount: "discount" in i ? i.discount : 0,
      taxRateBp: i.rate,
    })),
    ...extra,
  });
  return {
    invoiceId: "01TEST",
    orderCode: "HD-000001",
    issuedAt: new Date("2026-12-15T12:00:00+07:00"),
    tax: { method: settings.taxMethod, pricesIncludeTax: settings.pricesIncludeTax },
    seller,
    buyer: null,
    items: ITEMS.map((i) => {
      const l = price.lines.find((x) => x.id === i.id)!;
      return {
        name: i.name,
        unit: i.unit,
        quantity: Number(i.qty) - ("returned" in i ? Number(i.returned) : 0),
        unitPrice: i.unitPrice + ("mod" in i ? i.mod : 0),
        discount: l.discount,
        amount: l.amount,
        taxRateBp: i.rate,
      };
    }),
    discountShares: price.discountShares,
    surcharges: price.surcharges,
    taxBuckets: price.taxBuckets,
    rounding: price.rounding,
    total: price.total,
    paymentMethod: "Tiền mặt",
  };
}

const sumBy = (inv: EInvoiceInput, rate: number | null, f: "amountBeforeTax" | "vatAmount") =>
  inv.lines.filter((l) => l.vatRate === rate).reduce((s, l) => s + l[f], 0);

const extras: Partial<PriceInput> = {
  orderDiscount: { type: "PERCENT", value: 1000 },
  surcharges: [{ name: "Phí phục vụ 5%", type: "PERCENT", value: 500, taxRateBp: 800 }],
};

describe("T2.1 ánh xạ đơn sang hóa đơn điện tử", () => {
  it("khấu trừ, giá đã gồm thuế: dòng âm giảm giá theo mức thuế, thuế từng mức khớp, tổng khớp đơn", () => {
    const m = build(
      {
        taxMethod: "DEDUCTION",
        pricesIncludeTax: true,
        roundingStep: 1000,
        roundingMode: "nearest",
      },
      extras,
    );
    const inv = mapToEInvoice(m);
    expect(inv.invoiceType).toBe("VAT");
    expect(inv.total).toBe(m.total);
    expect(inv.totalBeforeTax + inv.totalTax).toBe(m.total);
    expect(inv.lines.reduce((s, l) => s + l.amountBeforeTax + l.vatAmount, 0)).toBe(m.total);
    // Mỗi dòng: chưa thuế + thuế = thành tiền theo giá đã gồm thuế
    for (const l of inv.lines) expect(l.amountBeforeTax + l.vatAmount).toBe(l.amount);
    // Giảm giá cả đơn: một dòng âm cho mỗi mức thuế có món (8%, 10%, KCT)
    const discounts = inv.lines.filter((l) => l.kind === "discount");
    expect(discounts.map((d) => d.vatRate).sort()).toEqual([10, 8, null].sort());
    expect(discounts.every((d) => d.amount < 0)).toBe(true);
    expect(-discounts.reduce((s, d) => s + d.amount, 0)).toBe(
      m.discountShares.reduce((s, d) => s + d.amount, 0),
    );
    // Tiền thuế các dòng mỗi mức đúng bằng tiền thuế của mức, khớp bảng tổng hợp thuế
    for (const b of m.taxBuckets) {
      const rate = b.rateBp === null ? null : b.rateBp / 100;
      expect(sumBy(inv, rate, "vatAmount")).toBe(b.tax);
      const row = inv.taxBreakdown.find((t) => t.vatRate === rate)!;
      expect(row).toEqual({ vatRate: rate, amountBeforeTax: b.base, vatAmount: b.tax });
    }
    // Thu khác thành một dòng; làm tròn thành dòng KCT
    expect(inv.lines.find((l) => l.kind === "surcharge")).toMatchObject({
      name: "Phí phục vụ 5%",
      vatRate: 8,
    });
    if (m.rounding) {
      expect(inv.lines.at(-1)).toMatchObject({
        kind: "rounding",
        vatRate: null,
        amount: m.rounding,
      });
    }
    // Món theo cân giữ số lượng lẻ; trả lại khi kiểm đồ trừ vào số lượng
    expect(inv.lines.find((l) => l.name === "Cá chẽm")?.quantity).toBe(1.35);
    expect(inv.lines.find((l) => l.name === "Bia lon")?.quantity).toBe(5);
  });

  it("khấu trừ, giá chưa gồm thuế: thuế cộng thêm, chưa thuế bằng thành tiền", () => {
    const m = build(
      { taxMethod: "DEDUCTION", pricesIncludeTax: false, roundingStep: 0, roundingMode: "nearest" },
      extras,
    );
    const inv = mapToEInvoice(m);
    expect(inv.lines.reduce((s, l) => s + l.amountBeforeTax + l.vatAmount, 0)).toBe(m.total);
    for (const l of inv.lines) expect(l.amountBeforeTax).toBe(l.amount);
    for (const b of m.taxBuckets) {
      const rate = b.rateBp === null ? null : b.rateBp / 100;
      expect(sumBy(inv, rate, "vatAmount")).toBe(b.tax);
      expect(sumBy(inv, rate, "amountBeforeTax")).toBe(b.base);
    }
  });

  it("phương pháp trực tiếp: hóa đơn bán hàng, không tách thuế, một dòng giảm giá", () => {
    const m = build(
      { taxMethod: "DIRECT", pricesIncludeTax: true, roundingStep: 1000, roundingMode: "nearest" },
      extras,
    );
    const inv = mapToEInvoice(m);
    expect(inv.invoiceType).toBe("SALES");
    expect(inv.totalTax).toBe(0);
    expect(inv.taxBreakdown).toEqual([]);
    expect(inv.lines.every((l) => l.vatRate === null && l.vatAmount === 0)).toBe(true);
    expect(inv.lines.filter((l) => l.kind === "discount")).toHaveLength(1);
    expect(inv.lines.reduce((s, l) => s + l.amount, 0)).toBe(m.total);
  });

  it("thiếu mã số thuế của quán là lỗi dữ liệu, không gửi đi", () => {
    const m = build({
      taxMethod: "DEDUCTION",
      pricesIncludeTax: true,
      roundingStep: 0,
      roundingMode: "nearest",
    });
    expect(() => mapToEInvoice({ ...m, seller: { ...seller, taxCode: " " } })).toThrow(
      EInvoiceDataError,
    );
  });

  it("tổng các dòng lệch tổng đơn thì báo lỗi dữ liệu thay vì gửi sai", () => {
    const m = build({
      taxMethod: "DEDUCTION",
      pricesIncludeTax: true,
      roundingStep: 0,
      roundingMode: "nearest",
    });
    expect(() => mapToEInvoice({ ...m, total: m.total + 1 })).toThrow(/lệch tổng đơn/);
  });
});

describe("T2.4 (phần hàm thuần) hạn gửi hóa đơn", () => {
  const tz = "Asia/Ho_Chi_Minh";
  it("trong ngày lập: hết 23:59 cùng ngày theo giờ Việt Nam", () => {
    const d = einvoiceDeadline(new Date("2026-12-15T21:30:00+07:00"), "same-day", tz);
    expect(d.toISOString()).toBe("2026-12-15T16:59:59.999Z");
    // Bán lúc 00:30 sáng (vẫn thuộc ngày bán hàng hôm trước) thì hạn là hết ngày dương lịch đó
    const late = einvoiceDeadline(new Date("2026-12-16T00:30:00+07:00"), "same-day", tz);
    expect(late.toISOString()).toBe("2026-12-16T16:59:59.999Z");
  });

  it("ngày làm việc tiếp theo: bỏ thứ Bảy, Chủ nhật", () => {
    // 18/12/2026 là thứ Sáu → hạn hết thứ Hai 21/12
    const fri = einvoiceDeadline(new Date("2026-12-18T20:00:00+07:00"), "next-working-day", tz);
    expect(fri.toISOString()).toBe("2026-12-21T16:59:59.999Z");
    const tue = einvoiceDeadline(new Date("2026-12-15T20:00:00+07:00"), "next-working-day", tz);
    expect(tue.toISOString()).toBe("2026-12-16T16:59:59.999Z");
  });

  it("sắp quá hạn khi còn ít hơn số giờ cài đặt, quá hạn khi đã qua hạn", () => {
    const deadline = new Date("2026-12-15T16:59:59.999Z");
    const at = (hhmm: string) => new Date(`2026-12-15T${hhmm}:00+07:00`);
    expect(deadlineState(deadline, at("20:00"), 3)).toBe("ok");
    expect(deadlineState(deadline, at("21:30"), 3)).toBe("soon");
    expect(deadlineState(deadline, at("21:30"), 2)).toBe("ok");
    expect(deadlineState(deadline, new Date("2026-12-15T17:05:00Z"), 3)).toBe("overdue");
    expect(deadlineText(deadline, at("21:30"))).toBe("còn 2 giờ");
    expect(deadlineText(deadline, new Date("2026-12-15T17:05:00Z"))).toBe("quá hạn 5 phút");
  });
});

describe("lỗi dữ liệu nhận biết được khi module nạp nhiều bản (chế độ phát triển)", () => {
  it("nhận theo dấu, không chỉ theo lớp", () => {
    expect(isDataError(new EInvoiceDataError("x"))).toBe(true);
    // Bản lớp khác (module nạp lần hai) vẫn mang dấu dataError
    expect(isDataError(Object.assign(new Error("Mã số thuế sai"), { dataError: true }))).toBe(true);
    expect(isDataError(new Error("mất internet"))).toBe(false);
  });
});
