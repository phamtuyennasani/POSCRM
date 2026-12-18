import { describe, expect, it } from "vitest";
import { billDoc, kitchenTicketDoc, refundDoc, shiftDoc, taxSymbol } from "@/modules/printing/docs";
import type { PrintBlock, PrintDoc } from "@/modules/printing/document";
import {
  sampleBillData,
  sampleShiftData,
  sampleTemplateDoc,
  sampleTicketContent,
} from "@/modules/printing/samples";
import {
  resolveTemplateOptions,
  TEMPLATE_DEFAULTS,
  TEMPLATE_KINDS,
  TEMPLATE_SECTIONS,
} from "@/modules/printing/templates";
import { renderDoc } from "@/modules/printing/render";

// 1A.3.4, 1A.3.6: mẫu in bật tắt từng dòng, bảng thuế GTGT theo từng thuế suất.

const store = {
  name: "Nhà hàng Thử",
  address: "12 Lê Lợi",
  phone: "0901234567",
  taxCode: "0312345678",
};
const deduction = { method: "DEDUCTION" as const, pricesIncludeTax: true };

/** Toàn bộ chữ trên phiếu, mỗi dòng một chuỗi, để kiểm tra có hay không có một dòng. */
function lines(doc: PrintDoc): string[] {
  return doc.blocks.flatMap((b: PrintBlock) => {
    if (b.type === "text") return [b.text];
    if (b.type === "row") return [`${b.left} | ${b.right}`];
    if (b.type === "cols") return [b.cols.map((c) => c.text).join(" | ")];
    if (b.type === "qr") return [`[QR] ${b.caption ?? ""}`];
    if (b.type === "image") return ["[ẢNH]"];
    return [];
  });
}

function moneyOf(text: string) {
  return Number(text.replace(/[^\d]/g, ""));
}

describe("tùy chọn mẫu in", () => {
  it("khóa thiếu hoặc sai kiểu lấy mặc định, khóa lạ bị bỏ qua", () => {
    const o = resolveTemplateOptions("RECEIPT", {
      showStoreName: false,
      greeting: 123,
      fontScale: "huge",
      hack: true,
    });
    expect(o.showStoreName).toBe(false);
    expect(o.greeting).toBe(TEMPLATE_DEFAULTS.RECEIPT.greeting);
    expect(o.fontScale).toBe("normal");
    expect("hack" in o).toBe(false);
    expect(resolveTemplateOptions("KITCHEN", null)).toEqual(TEMPLATE_DEFAULTS.KITCHEN);
  });

  it("trang chỉnh mẫu chỉ có các dòng có trong mẫu", () => {
    for (const kind of TEMPLATE_KINDS) {
      const keys = TEMPLATE_SECTIONS[kind].flatMap((s) => s.fields.map((f) => f.key));
      for (const k of keys) expect(Object.keys(TEMPLATE_DEFAULTS[kind])).toContain(k);
    }
  });
});

describe("1A.3.4 hóa đơn, tạm tính bật tắt từng dòng", () => {
  it("tắt dòng nào thì phiếu không còn dòng đó", () => {
    const data = sampleBillData(deduction, "RECEIPT");
    const full = lines(billDoc("RECEIPT", data, TEMPLATE_DEFAULTS.RECEIPT, store)).join("\n");
    expect(full).toContain("Nhà hàng Thử");
    expect(full).toContain("MST: 0312345678");
    expect(full).toContain("Thu ngân: Mai");
    expect(full).toContain("+ Trân châu x2");
    expect(full).toContain("· Cơm gà x1");
    expect(full).toContain("Tiền thừa");
    expect(full).toContain("Tra cứu hóa đơn điện tử");
    expect(full).toContain("Cảm ơn quý khách");

    const off = lines(
      billDoc(
        "RECEIPT",
        data,
        {
          ...TEMPLATE_DEFAULTS.RECEIPT,
          showStoreName: false,
          showTaxCode: false,
          showCashier: false,
          showModifiers: false,
          showComboItems: false,
          showPayments: false,
          showLookupQr: false,
          greeting: "",
          footer: "Wifi: Quan · 12345678",
        },
        store,
      ),
    ).join("\n");
    expect(off).not.toContain("Nhà hàng Thử");
    expect(off).not.toContain("MST:");
    expect(off).not.toContain("Thu ngân");
    expect(off).not.toContain("Trân châu");
    expect(off).not.toContain("Cơm gà");
    expect(off).not.toContain("Tiền thừa");
    expect(off).not.toContain("Tra cứu");
    expect(off).not.toContain("Cảm ơn");
    expect(off).toContain("Wifi: Quan · 12345678");
  });

  it("logo chỉ in khi bật và quán có ảnh logo", () => {
    const data = sampleBillData(deduction, "RECEIPT");
    const o = TEMPLATE_DEFAULTS.RECEIPT;
    expect(lines(billDoc("RECEIPT", data, o, store))).not.toContain("[ẢNH]");
    const logo = "data:image/png;base64,AAAA";
    expect(lines(billDoc("RECEIPT", data, o, { ...store, logo }))).toContain("[ẢNH]");
    expect(
      lines(billDoc("RECEIPT", data, { ...o, showLogo: false }, { ...store, logo })),
    ).not.toContain("[ẢNH]");
  });

  it("bật đơn giá thì mỗi món có thêm dòng số lượng x đơn giá", () => {
    const data = sampleBillData(deduction, "RECEIPT");
    const plain = lines(billDoc("RECEIPT", data, TEMPLATE_DEFAULTS.RECEIPT, store));
    expect(plain).toContain("Món | SL | Thành tiền");
    expect(plain.join("\n")).not.toContain("x 180.000");
    const withPrice = lines(
      billDoc("RECEIPT", data, { ...TEMPLATE_DEFAULTS.RECEIPT, showUnitPrice: true }, store),
    );
    expect(withPrice).toContain("Món · SL x Đơn giá | Thành tiền");
    expect(withPrice).toContain("Lẩu thái hải sản");
    expect(withPrice).toContain("   2 x 180.000 | 360.000 B");
    expect(withPrice).toContain("   1,35 x 320.000 | 432.000 B");
  });

  it("tạm tính in mã QR chuyển khoản, không in hình thức thanh toán", () => {
    const data = sampleBillData(deduction, "PROVISIONAL");
    const text = lines(billDoc("PROVISIONAL", data, TEMPLATE_DEFAULTS.PROVISIONAL, store)).join(
      "\n",
    );
    expect(text).toContain("PHIẾU TẠM TÍNH");
    expect(text).toContain("TỔNG TẠM TÍNH");
    expect(text).toContain("[QR] Quét mã để chuyển khoản");
    expect(text).not.toContain("Tiền mặt");
  });

  it("cỡ chữ lớn làm chữ to hơn, nhỏ làm chữ bé hơn", () => {
    const data = sampleBillData(deduction, "RECEIPT");
    const size = (fontScale: "small" | "normal" | "large") => {
      const d = billDoc("RECEIPT", data, { ...TEMPLATE_DEFAULTS.RECEIPT, fontScale }, store);
      const total = d.blocks.find((b) => b.type === "row" && b.left === "TỔNG THANH TOÁN");
      return total?.type === "row" ? total.size! : 0;
    };
    expect(size("large")).toBeGreaterThan(size("normal"));
    expect(size("small")).toBeLessThan(size("normal"));
  });
});

describe("1A.3.6 bảng thuế GTGT theo từng thuế suất", () => {
  it("giá đã gồm thuế: bảng có từng mức, tổng tiền thuế bằng tiền thuế của đơn", () => {
    const data = sampleBillData(deduction, "RECEIPT");
    const doc = billDoc("RECEIPT", data, TEMPLATE_DEFAULTS.RECEIPT, store);
    const text = lines(doc);
    expect(text).toContain("Thuế GTGT (đã gồm trong giá)");
    const rows = text.filter((l) => /^[AB] (10|8)%/.test(l));
    expect(rows).toHaveLength(2); // bia 10%, còn lại 8%
    const taxSum = rows.reduce((s, r) => s + moneyOf(r.split(" | ")[2]), 0);
    expect(taxSum).toBe(data.taxBuckets.reduce((s, b) => s + b.tax, 0));
    const baseSum = rows.reduce((s, r) => s + moneyOf(r.split(" | ")[1]), 0);
    // Giá đã gồm thuế: chưa thuế + thuế = tiền từng mức (trước làm tròn)
    expect(baseSum + taxSum).toBe(data.total - data.rounding);
    const sumRow = text.find((l) => l.startsWith("Cộng |"))!;
    expect(moneyOf(sumRow.split(" | ")[2])).toBe(taxSum);
  });

  it("ký hiệu mức thuế in cạnh từng món, khớp với bảng thuế", () => {
    const data = sampleBillData(deduction, "RECEIPT");
    const text = lines(billDoc("RECEIPT", data, TEMPLATE_DEFAULTS.RECEIPT, store));
    expect(taxSymbol(1000)).toBe("A");
    expect(taxSymbol(800)).toBe("B");
    expect(taxSymbol(null)).toBe("K");
    const beer = text.find((l) => l.startsWith("Bia Tiger lon"))!;
    expect(beer).toMatch(/ A$/);
    const hotpot = text.find((l) => l.startsWith("Lẩu thái hải sản"))!;
    expect(hotpot).toMatch(/ B$/);
  });

  it("giá cộng thêm thuế: có dòng thuế GTGT cộng vào tổng", () => {
    const data = sampleBillData({ method: "DEDUCTION", pricesIncludeTax: false }, "RECEIPT");
    const text = lines(billDoc("RECEIPT", data, TEMPLATE_DEFAULTS.RECEIPT, store));
    expect(data.taxAdded).toBeGreaterThan(0);
    expect(text).toContain(`Thuế GTGT | ${data.taxAdded.toLocaleString("vi-VN")}`);
    expect(text).toContain("Thuế GTGT");
    expect(text).not.toContain("Thuế GTGT (đã gồm trong giá)");
  });

  it("tắt được bảng thuế và ký hiệu; phương pháp trực tiếp thì không in dù đang bật", () => {
    const data = sampleBillData(deduction, "RECEIPT");
    const off = lines(
      billDoc(
        "RECEIPT",
        data,
        { ...TEMPLATE_DEFAULTS.RECEIPT, showTaxTable: false, showTaxSymbol: false },
        store,
      ),
    );
    expect(off.join("\n")).not.toContain("Thuế GTGT");
    expect(off.find((l) => l.startsWith("Bia Tiger lon"))).not.toMatch(/ A$/);

    const direct = sampleBillData({ method: "DIRECT", pricesIncludeTax: true }, "RECEIPT");
    const d = lines(billDoc("RECEIPT", direct, TEMPLATE_DEFAULTS.RECEIPT, store));
    expect(d.join("\n")).not.toContain("Thuế GTGT");
    expect(d.find((l) => l.startsWith("Bia Tiger lon"))).not.toMatch(/ A$/);
  });
});

describe("1A.3.4 phiếu bếp, phiếu hủy, phiếu bàn giao ca", () => {
  it("phiếu bếp theo mẫu: tiêu đề, tắt topping, ghi chú, combo", () => {
    const c = sampleTicketContent("KITCHEN");
    const full = lines(kitchenTicketDoc("ORDER", c, TEMPLATE_DEFAULTS.KITCHEN)).join("\n");
    expect(full).toContain("PHIẾU CHẾ BIẾN");
    expect(full).toContain("+ Thêm mực");
    expect(full).toContain("* Ít cay");
    expect(full).toContain("thuộc Combo trưa");
    expect(full).toContain("Người gọi: Mai");
    const off = lines(
      kitchenTicketDoc("ORDER", c, {
        ...TEMPLATE_DEFAULTS.KITCHEN,
        title: "BẾP",
        showModifiers: false,
        showNotes: false,
        showComboName: false,
        showStaff: false,
      }),
    ).join("\n");
    expect(off).toContain("BẾP");
    expect(off).not.toContain("Thêm mực");
    expect(off).not.toContain("Ít cay");
    expect(off).not.toContain("Combo trưa");
    expect(off).not.toContain("Người gọi");
    // Tên bàn và món luôn in, không tắt được
    expect(off).toContain("Bàn 3");
    expect(off).toContain("Lẩu thái hải sản");
  });

  it("phiếu hủy có lý do; nhắc món giữ tiêu đề cố định", () => {
    const cancel = lines(
      kitchenTicketDoc("CANCEL", sampleTicketContent("CANCEL"), TEMPLATE_DEFAULTS.CANCEL),
    );
    expect(cancel).toContain("HỦY MÓN");
    expect(cancel).toContain("Lý do: Khách đổi món");
    expect(cancel.join("\n")).toContain("Người hủy: Mai");
    const remind = lines(
      kitchenTicketDoc("REMIND", sampleTicketContent("KITCHEN"), TEMPLATE_DEFAULTS.KITCHEN),
    );
    expect(remind).toContain("NHẮC MÓN");
  });

  it("phiếu bàn giao ca tính chênh lệch tiền mặt, có chỗ ký", () => {
    const text = lines(shiftDoc(sampleShiftData(), TEMPLATE_DEFAULTS.SHIFT, store)).join("\n");
    expect(text).toContain("PHIẾU BÀN GIAO CA");
    expect(text).toContain("Tiền mặt lý thuyết | 8.160.000");
    expect(text).toContain("Chênh lệch | −10.000");
    expect(text).toContain("Người giao | Người nhận");
    const off = lines(
      shiftDoc(
        sampleShiftData(),
        { ...TEMPLATE_DEFAULTS.SHIFT, showCashCount: false, showSignatures: false },
        store,
      ),
    ).join("\n");
    expect(off).not.toContain("Chênh lệch");
    expect(off).not.toContain("Người giao");
  });

  it("mọi mẫu dựng được thành ảnh đúng khổ 58mm và 80mm", async () => {
    for (const kind of TEMPLATE_KINDS) {
      const doc = sampleTemplateDoc(kind, TEMPLATE_DEFAULTS[kind], store, deduction);
      const r80 = await renderDoc(doc, 80);
      const r58 = await renderDoc(doc, 58);
      expect(r80.width).toBe(576);
      expect(r58.width).toBe(384);
      expect(r80.bits.some((b) => b !== 0)).toBe(true);
    }
  });
});

describe("2.2.5 phiếu hoàn tiền", () => {
  const data = {
    code: "PH-000007",
    at: "2026-12-15T06:03:00.000Z",
    shift: "Ca 2 · 15/12",
    by: "Mai",
    approvedBy: "Hòa",
    orderCode: "DH-000123",
    orderAt: "2026-12-15T05:27:00.000Z",
    items: [
      { kind: "ITEM", name: "Gỏi cuốn", unit: "phần", quantity: 1, amount: 65_000 },
      { kind: "ITEM", name: "Cua rang me", unit: "kg", quantity: 0.5, amount: 390_000 },
      { kind: "SURCHARGE", name: "Phí phục vụ", unit: "", quantity: 1, amount: 22_750 },
    ],
    amount: 477_750,
    method: "Tiền mặt",
    reason: "Món lỗi, khách trả lại",
  };

  it("in đủ mã phiếu, hóa đơn gốc, món hoàn, tiền, hình thức, lý do, người duyệt, chỗ ký", () => {
    const text = lines(refundDoc(data, { name: "Nhà hàng Thử" })).join("\n");
    expect(text).toContain("PHIẾU HOÀN TIỀN");
    expect(text).toContain("PH-000007");
    expect(text).toContain("Hóa đơn gốc | DH-000123");
    expect(text).toContain("1 Gỏi cuốn | −65.000");
    expect(text).toContain("0,5 kg Cua rang me | −390.000");
    expect(text).toContain("Phí phục vụ | −22.750");
    expect(text).toContain("Tiền hoàn | 477.750đ");
    expect(text).toContain("Hoàn bằng | Tiền mặt");
    expect(text).toContain("Lý do: Món lỗi, khách trả lại");
    expect(text).toContain("Người duyệt | Hòa");
    expect(text).toContain("Người lập | Khách nhận tiền");
    expect(text).not.toContain("IN LẠI");
    expect(lines(refundDoc({ ...data, reprint: true }, { name: "" })).join("\n")).toContain(
      "(IN LẠI)",
    );
  });

  it("phiếu bàn giao ca in hoàn tiền và doanh thu thuần", () => {
    const text = lines(
      shiftDoc(
        {
          code: "Ca 2 · CA-000002",
          cashier: "Mai",
          openedAt: "2026-12-15T05:00:00.000Z",
          closedAt: null,
          receiptCount: 3,
          revenue: 1_000_000,
          discountTotal: 0,
          payments: [{ label: "Tiền mặt", amount: 1_000_000 }],
          openingCash: 500_000,
          cashSales: 1_000_000,
          cashRefunds: 100_000,
          refunds: [{ label: "Tiền mặt", amount: 100_000 }],
          cashIn: [],
          cashOut: [],
          expectedCash: 1_400_000,
          countedCash: null,
          cancelledItems: 0,
          cancelledOrders: 0,
        },
        TEMPLATE_DEFAULTS.SHIFT,
        { name: "Nhà hàng Thử" },
      ),
    ).join("\n");
    expect(text).toContain("Hoàn tiền | −100.000");
    expect(text).toContain("Doanh thu thuần | 900.000");
    expect(text).toContain("Hoàn Tiền mặt | −100.000");
    expect(text).toContain("Hoàn tiền mặt | −100.000");
  });
});

describe("đơn từ app (2.7.1)", () => {
  it("phiếu bếp và hóa đơn ghi tên app, mã đơn thay cho tên bàn", () => {
    const app = "GrabFood · GF-123";
    const ticket = kitchenTicketDoc(
      "ORDER",
      { ...sampleTicketContent("KITCHEN"), tables: "", queueNumber: null, app },
      TEMPLATE_DEFAULTS.KITCHEN,
    );
    expect(lines(ticket)).toContain(app);
    const bill = billDoc(
      "RECEIPT",
      { ...sampleBillData(deduction, "RECEIPT"), tables: "", queueNumber: null, app },
      TEMPLATE_DEFAULTS.RECEIPT,
      store,
    );
    expect(lines(bill).some((l) => l.startsWith(app))).toBe(true);
    expect(lines(bill).some((l) => l.includes("Mang về"))).toBe(false);
  });
});
