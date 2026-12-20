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
import { fitPaper } from "@/modules/printing/paper-layout";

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
    if (b.type === "row") return [`${b.left} | ${b.right}`, ...(b.caption ? [b.caption] : [])];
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

  it("khổ 80 có cột đơn giá, khổ 58 đưa phép tính xuống dưới tên món", () => {
    const data = sampleBillData(deduction, "RECEIPT");
    const doc = billDoc("RECEIPT", data, TEMPLATE_DEFAULTS.RECEIPT, store);
    const measure = (s: string) => s.length * 10;
    const onPaper = (width: number) =>
      lines({ ...doc, blocks: fitPaper(doc.blocks, width, measure) });
    const narrow = onPaper(384);
    expect(narrow).toContain("Món · SL × Đơn giá | Thành tiền");
    expect(narrow).toContain("Lẩu thái hải sản [B]");
    expect(narrow).toContain("   2 × 180.000 | 360.000");
    expect(narrow).toContain("   1,35 kg × 320.000 | 432.000");
    const wide = onPaper(576);
    expect(wide).toContain("Món | SL | Đơn giá | Thành tiền");
    expect(wide).toContain("Cá chẽm hấp xì dầu [B] | 1,35 kg | 320.000 | 432.000");
    const plain = lines(
      billDoc("RECEIPT", data, { ...TEMPLATE_DEFAULTS.RECEIPT, showUnitPrice: false }, store),
    );
    expect(plain).toContain("Món | SL | Thành tiền");
    expect(plain.join("\n")).not.toContain("180.000");
  });

  it("số lớn làm cả bảng đổi bố cục cùng lúc, không tách số tiền trong cột hẹp", () => {
    const data = sampleBillData(deduction, "RECEIPT");
    data.lines[0] = {
      ...data.lines[0],
      quantity: 120.125,
      unitPrice: 12_000_000,
      amount: 1_441_500_000,
      unit: "kg",
    };
    const doc = billDoc("RECEIPT", data, TEMPLATE_DEFAULTS.RECEIPT, store);
    const blocks = fitPaper(doc.blocks, 576, (s) => s.length * 12);
    expect(lines({ ...doc, blocks })).toContain("   120,125 kg × 12.000.000 | 1.441.500.000");
    expect(blocks.some((b) => b.type === "cols" && b.table === "items")).toBe(false);
    expect(doc.blocks.some((b) => b.type === "cols" && b.table === "items")).toBe(true);
  });

  it("tạm tính thu một phần nhấn số còn phải trả, thu đủ thì không in QR chuyển khoản", () => {
    const data = sampleBillData(deduction, "PROVISIONAL");
    const print = (paidTotal: number) =>
      billDoc("PROVISIONAL", { ...data, paidTotal }, TEMPLATE_DEFAULTS.PROVISIONAL, store);
    const doc = print(data.total - 150000);
    expect(doc.blocks).toContainEqual(
      expect.objectContaining({ left: "TỔNG TẠM TÍNH", caption: "Đã bao gồm thuế GTGT" }),
    );
    expect(lines(doc).filter((line) => line === "Đã bao gồm thuế GTGT")).toHaveLength(1);
    expect(doc.blocks).toContainEqual(
      expect.objectContaining({ total: true, left: "CÒN PHẢI TRẢ", right: "150.000đ" }),
    );
    expect(print(data.total).blocks.some((b) => b.type === "qr")).toBe(false);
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
  it.each(["RECEIPT", "PROVISIONAL"] as const)(
    "%s in chú thích thuế trong cùng khung với tổng tiền, cả khi ẩn bảng chi tiết",
    (kind) => {
      const data = sampleBillData(deduction, kind);
      const doc = billDoc(kind, data, { ...TEMPLATE_DEFAULTS[kind], showTaxTable: false }, store);
      expect(doc.blocks).toContainEqual(
        expect.objectContaining({
          type: "row",
          total: true,
          right: "1.182.000đ",
          caption: "Đã bao gồm thuế GTGT",
        }),
      );
      expect(lines(doc)).not.toContain("Chi tiết thuế GTGT");
    },
  );

  it("không ghi đã gồm thuế khi không phát sinh tiền thuế", () => {
    const data = sampleBillData(deduction, "RECEIPT");
    data.taxBuckets = [{ rateBp: 0, base: data.itemsTotal, gross: data.itemsTotal, tax: 0 }];
    expect(lines(billDoc("RECEIPT", data, TEMPLATE_DEFAULTS.RECEIPT, store))).not.toContain(
      "Đã bao gồm thuế GTGT",
    );
  });

  it("giá đã gồm thuế: bảng có từng mức, tổng tiền thuế bằng tiền thuế của đơn", () => {
    const data = sampleBillData(deduction, "RECEIPT");
    const doc = billDoc("RECEIPT", data, TEMPLATE_DEFAULTS.RECEIPT, store);
    const text = lines(doc);
    expect(text).toContain("Chi tiết thuế GTGT");
    expect(text[text.indexOf("TỔNG THANH TOÁN | 1.182.000đ") + 1]).toBe("Đã bao gồm thuế GTGT");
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
    expect(beer).toContain("Bia Tiger lon [A] |");
    const hotpot = text.find((l) => l.startsWith("Lẩu thái hải sản"))!;
    expect(hotpot).toContain("Lẩu thái hải sản [B] |");
  });

  it("giá cộng thêm thuế: có dòng thuế GTGT cộng vào tổng", () => {
    const data = sampleBillData({ method: "DEDUCTION", pricesIncludeTax: false }, "RECEIPT");
    const text = lines(billDoc("RECEIPT", data, TEMPLATE_DEFAULTS.RECEIPT, store));
    expect(data.taxAdded).toBeGreaterThan(0);
    expect(text).toContain(`Thuế GTGT | ${data.taxAdded.toLocaleString("vi-VN")}`);
    expect(text).toContain("Chi tiết thuế GTGT");
    expect(text).toContain("Đã bao gồm thuế GTGT");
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
    expect(off).not.toContain("Chi tiết thuế GTGT");
    expect(off.join("\n")).not.toContain("Thuế suất");
    expect(off.find((l) => l.startsWith("Bia Tiger lon"))).not.toContain("[A]");

    const direct = sampleBillData({ method: "DIRECT", pricesIncludeTax: true }, "RECEIPT");
    const d = lines(billDoc("RECEIPT", direct, TEMPLATE_DEFAULTS.RECEIPT, store));
    expect(d.join("\n")).not.toMatch(/thuế GTGT/i);
    expect(d.find((l) => l.startsWith("Bia Tiger lon"))).not.toContain("[A]");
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

  it("tách cọc nhận và cọc đã trừ, tôn trọng tùy chọn mẫu và ẩn khi không phát sinh", () => {
    const data = sampleShiftData();
    const render = (showCashTransactions: boolean, showPaymentMethods: boolean) =>
      lines(
        shiftDoc(
          data,
          { ...TEMPLATE_DEFAULTS.SHIFT, showCashTransactions, showPaymentMethods },
          store,
        ),
      );
    const all = render(true, true);
    expect(all).toEqual(
      expect.arrayContaining([
        "Thanh toán ngoài cọc",
        "Đối soát tiền cọc",
        "Cọc nhận trong ca | 150.000",
        "· Tiền mặt (phiếu thu) | 50.000",
        "· Chuyển khoản | 100.000",
        "Cọc ca trước đã trừ | 200.000",
        "Cọc đã trừ không cộng lại vào két.",
        "Tổng cọc đang giữ | 350.000",
        "Khách chưa đến · 3 phiếu có cọc",
      ]),
    );
    expect(render(true, false)).not.toContain("Cọc ca trước đã trừ | 200.000");
    expect(render(false, true)).not.toContain("Cọc nhận trong ca | 150.000");
    expect(render(false, true)).not.toContain("Tổng cọc đang giữ | 350.000");
    expect(render(true, false)).toContain("Tổng cọc đang giữ | 350.000");
    expect(render(false, false)).not.toContain("Đối soát tiền cọc");
    data.deposits = undefined;
    expect(render(true, true)).not.toContain("Đối soát tiền cọc");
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

  it("không chạm mép giấy với cỡ chữ lớn, mã dài và tiền tỷ trên khổ 58 mm", async () => {
    const data = sampleBillData(deduction, "RECEIPT");
    const doc = billDoc(
      "RECEIPT",
      {
        ...data,
        total: 1_234_567_890,
        cashier: "Nguyễn Thị Thu Trang",
        customer: { company: "Công ty " + "ABC".repeat(27) },
        lookup: { url: null, code: "HD".repeat(40) },
      },
      { ...TEMPLATE_DEFAULTS.RECEIPT, fontScale: "large" },
      store,
    );
    const r = await renderDoc(doc, 58);
    const bytes = r.width / 8;
    expect(r.bits.some((v, i) => (i % bytes === 0 || i % bytes === bytes - 1) && v !== 0)).toBe(
      false,
    );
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

it("T3.12 tạm tính tách cọc và chỉ yêu cầu số còn phải trả", () => {
  const data = sampleBillData(deduction, "PROVISIONAL");
  const rows = lines(
    billDoc(
      "PROVISIONAL",
      { ...data, deposit: 50000, paidTotal: 20000 },
      TEMPLATE_DEFAULTS.PROVISIONAL,
      store,
    ),
  );
  expect(rows).toContain("Đã đặt cọc | 50.000");
  expect(rows).toContain("Đã trả thêm | 20.000");
  expect(rows).not.toContain("ĐÃ THANH TOÁN ĐỦ");
  expect(moneyOf(rows.find((l) => l.includes("CÒN PHẢI TRẢ"))!)).toBe(data.total - 70000);
});

it("Hóa đơn giữ tổng đã gồm thuế và số sau cọc khi ẩn hình thức thanh toán", () => {
  const data = sampleBillData(deduction, "RECEIPT");
  const doc = billDoc(
    "RECEIPT",
    { ...data, deposit: 200000, paidTotal: data.total - 200000 },
    { ...TEMPLATE_DEFAULTS.RECEIPT, showPayments: false },
    store,
  );
  expect(doc.blocks).toContainEqual(
    expect.objectContaining({ left: "TỔNG HÓA ĐƠN", caption: "Đã bao gồm thuế GTGT" }),
  );
  const rows = lines(doc);
  expect(rows).toContain("Đã đặt cọc | 200.000");
  expect(rows).toContain("ĐÃ THANH TOÁN ĐỦ");
  expect(rows.filter((l) => l.startsWith("CÒN PHẢI TRẢ"))).toEqual(["CÒN PHẢI TRẢ | 982.000đ"]);
  expect(rows.some((l) => l.startsWith("Tiền mặt |"))).toBe(false);
});
