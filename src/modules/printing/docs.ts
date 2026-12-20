import {
  DEPOSIT_NOTE,
  hasAppliedDeposit,
  heldDepositRow,
  shiftDepositRows,
  type ShiftDeposits,
} from "@/modules/shifts/deposits";
import { foreignText } from "@/modules/extensions/currency";
// Dựng nội dung phiếu in theo mẫu (1A.3.4, 1A.3.6): hóa đơn, tạm tính, phiếu bếp, phiếu hủy,
// phiếu bàn giao ca. Hàm thuần: nhận dữ liệu và tùy chọn mẫu, trả về PrintDoc để dựng ảnh và in.
// Dùng được cả ở máy chủ và trong kiểm thử, không đọc cơ sở dữ liệu.
import { formatDateTime, formatMoney } from "@/lib/format";
import type { TaxBucket, TaxMethod } from "@/modules/orders/pricing";
import { taxRateLabel } from "@/modules/orders/pricing";
import type { SalesReport } from "@/modules/reports/shared";
import type { PrintBlock, PrintDoc } from "./document";
import {
  FONT_SCALES,
  type BillOptions,
  type FontScale,
  type KitchenOptions,
  type ShiftOptions,
} from "./templates";

export interface StoreInfo {
  name: string;
  address?: string;
  phone?: string;
  taxCode?: string;
  logo?: string; // ảnh dạng data URL
}

// ───────────────────────────── Ký hiệu mức thuế (1A.3.6) ─────────────────────────────

const TAX_SYMBOLS: Record<string, string> = {
  "1000": "A",
  "800": "B",
  "500": "C",
  "0": "D",
  none: "K",
};

/** Ký hiệu in cạnh từng món để đối chiếu với bảng thuế: A 10%, B 8%, C 5%, D 0%, K không chịu thuế. */
export function taxSymbol(rateBp: number | null): string {
  return TAX_SYMBOLS[rateBp === null ? "none" : String(rateBp)] ?? taxRateLabel(rateBp);
}

function qtyText(q: number) {
  return Number.isInteger(q) ? String(q) : q.toLocaleString("vi-VN", { maximumFractionDigits: 3 });
}

function minus(amount: number) {
  return `−${formatMoney(Math.abs(amount))}`;
}

function signed(amount: number) {
  return amount < 0 ? minus(amount) : `+${formatMoney(amount)}`;
}

function heading(text: string, size = 26): PrintBlock {
  return { type: "text", text, size, bold: true, align: "center", ruled: true };
}

function totalRow(left: string, right: string, caption?: string): PrintBlock {
  return { type: "row", left, right, bold: true, size: 32, total: true, caption };
}

/** Đổi cỡ chữ của mọi dòng theo tùy chọn cỡ chữ của mẫu. */
function scaled(blocks: PrintBlock[], scale: FontScale): PrintBlock[] {
  const f = FONT_SCALES[scale] ?? 1;
  if (f === 1) return blocks;
  return blocks.map((b) => {
    if (b.type === "text" || b.type === "row" || b.type === "cols") {
      return { ...b, size: Math.round((b.size ?? (b.type === "cols" ? 22 : 24)) * f) };
    }
    return b;
  });
}

// ───────────────────────────── Hóa đơn và tạm tính ─────────────────────────────

export interface BillLine {
  name: string;
  quantity: number;
  unit: string;
  unitPrice: number; // đơn giá gồm topping
  amount: number; // thành tiền sau giảm giá dòng
  discount?: number;
  taxRateBp: number | null;
  modifiers?: { name: string; quantity: number }[];
  subtitle?: string;
  timeLines?: { label: string; amount: number }[];
  children?: { name: string; quantity: number }[]; // món trong combo
  note?: string | null;
}

export interface BillData {
  code: string;
  tables: string; // để trống nếu mang về
  queueNumber?: number | null;
  app?: string | null; // đơn từ app: "GrabFood · GF-123"
  guestCount: number;
  cashier: string | null;
  at: string; // ISO
  lines: BillLine[];
  itemsTotal: number;
  orderDiscount: number;
  orderDiscountLabel?: string | null; // ví dụ "Giảm giá 10%"
  surcharges: { name: string; amount: number }[];
  taxAdded: number;
  rounding: number;
  total: number;
  paidTotal?: number; // Số đã thu thêm ngoài cọc, dùng cho phiếu tạm tính.
  deposit?: number; // Toàn bộ tiền cọc nhận khi đặt bàn.
  depositRefund?: number;
  taxBuckets: TaxBucket[];
  tax: { method: TaxMethod; pricesIncludeTax: boolean };
  payments?: { label: string; amount: number }[];
  received?: number | null; // tiền khách đưa
  change?: number | null; // tiền thừa
  invoiceLink?: string | null;
  paymentQr?: { data: string; caption: string } | null;
  /** Hóa đơn điện tử đã phát hành (2.1.5): mã tra cứu, đường dẫn tra cứu (có thì in QR) */
  lookup?: { url: string | null; code: string } | null;
  /** Chưa phát hành kịp lúc in: in dòng "đang phát hành" */
  einvoicePending?: boolean;
  customer?: {
    name?: string | null;
    phone?: string | null;
    company?: string | null;
    taxCode?: string | null;
    address?: string | null;
  } | null;
  printCount?: number; // tạm tính in lần thứ mấy
  reprint?: boolean;
}

export function billDoc(
  kind: "RECEIPT" | "PROVISIONAL",
  data: BillData,
  o: BillOptions,
  store: StoreInfo,
): PrintDoc {
  const deduction = data.tax.method === "DEDUCTION";
  const withSymbol = o.showTaxSymbol && deduction;
  const b: PrintBlock[] = [];

  // Đầu phiếu
  if (o.showLogo && store.logo) b.push({ type: "image", dataUrl: store.logo, width: 160 });
  if (o.showStoreName && store.name)
    b.push({ type: "text", text: store.name, align: "center", size: 34, bold: true });
  if (o.showAddress && store.address)
    b.push({ type: "text", text: store.address, align: "center", size: 19 });
  const contact = [
    o.showPhone && store.phone ? `ĐT: ${store.phone}` : "",
    o.showTaxCode && store.taxCode ? `MST: ${store.taxCode}` : "",
  ].filter(Boolean);
  if (contact.length)
    b.push({ type: "text", text: contact.join(" · "), align: "center", size: 19 });
  if (o.title) b.push(heading(o.title));
  if (data.reprint)
    b.push({ type: "text", text: "(IN LẠI)", align: "center", size: 22, bold: true });
  else if (kind === "PROVISIONAL" && (data.printCount ?? 1) > 1)
    b.push({ type: "text", text: `(In lần ${data.printCount})`, align: "center", size: 20 });

  // Thông tin đơn
  const where =
    data.tables || data.app || (data.queueNumber ? `Mang về · Số ${data.queueNumber}` : "Mang về");
  const left1 = [
    o.showTable ? where : "",
    o.showGuestCount && data.tables ? `${data.guestCount} khách` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const right1 = o.showOrderCode ? data.code : "";
  if (left1 || right1) b.push({ type: "row", left: left1, right: right1, size: 22, bold: true });
  const left2 = o.showCashier && data.cashier ? `Thu ngân: ${data.cashier}` : "";
  const right2 = o.showTime ? formatDateTime(data.at) : "";
  if (left2 || right2) b.push({ type: "row", left: left2, right: right2, size: 20 });
  if (o.showCustomer && data.customer) {
    const c = data.customer;
    if (c.name || c.phone)
      b.push({
        type: "text",
        text: `Khách: ${[c.name, c.phone].filter(Boolean).join(" · ")}`,
        size: 20,
      });
    if (c.company) b.push({ type: "text", text: `Đơn vị: ${c.company}`, size: 20 });
    if (c.taxCode) b.push({ type: "text", text: `MST người mua: ${c.taxCode}`, size: 20 });
    if (c.address) b.push({ type: "text", text: `Địa chỉ: ${c.address}`, size: 20 });
  }
  b.push({ type: "divider", style: "solid" });

  // Máy in chính và dự phòng có thể khác khổ. Giữ từng cột tới lúc dựng ảnh.
  const itemRow = (
    name: string,
    qty: string,
    price: string,
    amount: string,
    header = false,
  ): PrintBlock => ({
    type: "cols",
    table: "items",
    header,
    size: header ? 19 : 20,
    bold: header,
    cols: [
      { text: name, width: 46 },
      { text: qty, width: 10, align: "center" },
      ...(o.showUnitPrice ? [{ text: price, width: 20, align: "right" as const }] : []),
      { text: amount, width: 24, align: "right" },
    ],
  });
  b.push(itemRow("Món", "SL", "Đơn giá", "Thành tiền", true), { type: "divider" });
  for (const l of data.lines) {
    const qty = qtyText(l.quantity) + (l.unit === "kg" ? " kg" : "");
    const mark = withSymbol ? ` [${taxSymbol(l.taxRateBp)}]` : "";
    b.push(
      itemRow(
        l.name + mark,
        qty,
        formatMoney(l.unitPrice),
        formatMoney(l.amount + (l.discount ?? 0)),
      ),
    );
    if (l.subtitle) b.push({ type: "text", text: l.subtitle, indent: 15, size: 18 });
    for (const t of l.timeLines ?? [])
      b.push({ type: "row", left: t.label, right: formatMoney(t.amount), size: 18 });
    if (o.showModifiers)
      for (const m of l.modifiers ?? [])
        b.push({
          type: "text",
          text: `+ ${m.name}${m.quantity > 1 ? ` x${m.quantity}` : ""}`,
          indent: 20,
          size: 18,
        });
    if (o.showComboItems)
      for (const c of l.children ?? [])
        b.push({ type: "text", text: `· ${c.name} x${qtyText(c.quantity)}`, indent: 20, size: 18 });
    if (o.showNotes && l.note) b.push({ type: "text", text: `* ${l.note}`, indent: 20, size: 18 });
    if (l.discount)
      b.push({ type: "row", left: "   Giảm giá món", right: minus(l.discount), size: 20 });
  }
  b.push({ type: "divider", style: "solid" });

  // Các khoản
  b.push({ type: "row", left: "Tiền hàng", right: formatMoney(data.itemsTotal), size: 22 });
  if (data.orderDiscount)
    b.push({
      type: "row",
      left: data.orderDiscountLabel || "Giảm giá",
      right: minus(data.orderDiscount),
      size: 22,
    });
  for (const s of data.surcharges)
    if (s.amount) b.push({ type: "row", left: s.name, right: formatMoney(s.amount), size: 22 });
  if (data.taxAdded)
    b.push({ type: "row", left: "Thuế GTGT", right: formatMoney(data.taxAdded), size: 22 });
  if (data.rounding)
    b.push({ type: "row", left: "Làm tròn", right: signed(data.rounding), size: 22 });
  // Tổng đơn đã gồm cả thuế nằm trong giá lẫn thuế cộng thêm, kể cả khi ẩn bảng chi tiết.
  const taxNote =
    deduction && data.taxBuckets.some((bucket) => bucket.tax > 0)
      ? "Đã bao gồm thuế GTGT"
      : undefined;
  // Hóa đơn thể hiện số cần thanh toán sau cọc, rồi liệt kê cách khách đã trả số đó.
  // Phiếu tạm tính còn trừ cả những lần thu một phần tại quầy.
  const paid = kind === "PROVISIONAL" ? (data.paidTotal ?? 0) : 0;
  const deposit = data.deposit ?? 0;
  const due = Math.max(0, data.total - paid - deposit);
  if (paid > 0 || deposit > 0) {
    b.push({
      type: "row",
      left: kind === "RECEIPT" ? "TỔNG HÓA ĐƠN" : "TỔNG TẠM TÍNH",
      right: formatMoney(data.total),
      caption: taxNote,
      size: 22,
      bold: true,
    });
    if (deposit)
      b.push({
        type: "row",
        left: "Đã đặt cọc",
        right: formatMoney(deposit),
        size: 22,
        bold: true,
      });
    if (paid)
      b.push({
        type: "row",
        left: deposit ? "Đã trả thêm" : "Đã thanh toán",
        right: formatMoney(paid),
        size: 22,
      });
    b.push(totalRow("CÒN PHẢI TRẢ", `${formatMoney(due)}đ`));
    if (data.depositRefund)
      b.push({
        type: "row",
        left: "Hoàn cọc thừa",
        right: formatMoney(data.depositRefund),
        size: 22,
        bold: true,
      });
  } else {
    b.push(
      totalRow(
        kind === "RECEIPT" ? "TỔNG THANH TOÁN" : "TỔNG TẠM TÍNH",
        `${formatMoney(data.total)}đ`,
        taxNote,
      ),
    );
  }

  if (kind === "RECEIPT" && o.showPayments && data.payments?.length) {
    for (const p of data.payments)
      b.push({ type: "row", left: p.label, right: formatMoney(p.amount), size: 22 });
    if (data.received != null)
      b.push({ type: "row", left: "Khách đưa", right: formatMoney(data.received), size: 22 });
    if (data.change)
      b.push({
        type: "row",
        left: "Tiền thừa",
        right: formatMoney(data.change),
        size: 22,
        bold: true,
      });
  }

  if (kind === "RECEIPT" && deposit)
    b.push({ type: "text", text: "ĐÃ THANH TOÁN ĐỦ", align: "center", size: 21, bold: true });

  // Bảng thuế GTGT theo từng thuế suất (1A.3.6, KE-HOACH 5.3)
  if (o.showTaxTable && deduction && data.taxBuckets.length) {
    b.push(heading("Chi tiết thuế GTGT", 19));
    const taxCols = (a: string, base: string, tax: string) => [
      { text: a, width: 30 },
      { text: base, width: 38, align: "right" as const },
      { text: tax, width: 32, align: "right" as const },
    ];
    b.push({
      type: "cols",
      table: "tax",
      size: 18,
      bold: true,
      cols: taxCols("Thuế suất", "Chưa thuế", "Tiền thuế"),
    });
    for (const t of data.taxBuckets) {
      const label = t.rateBp === null ? "KCT" : taxRateLabel(t.rateBp);
      b.push({
        type: "cols",
        table: "tax",
        size: 19,
        cols: taxCols(
          withSymbol ? `${taxSymbol(t.rateBp)} ${label}` : label,
          formatMoney(t.base),
          formatMoney(t.tax),
        ),
      });
    }
    if (data.taxBuckets.length > 1)
      b.push({
        type: "cols",
        table: "tax",
        size: 19,
        bold: true,
        cols: taxCols(
          "Cộng",
          formatMoney(data.taxBuckets.reduce((s, t) => s + t.base, 0)),
          formatMoney(data.taxBuckets.reduce((s, t) => s + t.tax, 0)),
        ),
      });
  }

  // Mã QR
  if (kind === "PROVISIONAL" && data.invoiceLink)
    b.push({
      type: "qr",
      data: data.invoiceLink,
      size: 208,
      caption: "Quét để nhập thông tin xuất hóa đơn · 15 phút",
    });
  if (kind === "PROVISIONAL" && o.showPaymentQr && data.paymentQr && due > 0) {
    b.push({ type: "qr", data: data.paymentQr.data, size: 264, caption: data.paymentQr.caption });
  }
  if (kind === "RECEIPT" && o.showLookupQr && data.lookup) {
    if (data.lookup.url)
      b.push({
        type: "qr",
        data: data.lookup.url,
        size: 216,
        caption: `Tra cứu hóa đơn điện tử: ${data.lookup.code}`,
      });
    else
      b.push({
        type: "text",
        text: `Mã tra cứu hóa đơn điện tử: ${data.lookup.code}`,
        align: "center",
        size: 20,
      });
  } else if (kind === "RECEIPT" && o.showLookupQr && data.einvoicePending) {
    b.push({
      type: "text",
      text: "Hóa đơn điện tử đang phát hành",
      align: "center",
      size: 20,
    });
  }

  if (o.greeting || o.footer) b.push({ type: "divider" });
  if (o.greeting) b.push({ type: "text", text: o.greeting, align: "center", size: 20, bold: true });
  if (o.footer) b.push({ type: "text", text: o.footer, align: "center", size: 18 });

  const name = kind === "RECEIPT" ? "Hóa đơn" : "Tạm tính";
  return { title: `${name} ${data.code}`, blocks: scaled(b, o.fontScale) };
}

// ───────────────────────────── Phiếu bếp, phiếu hủy ─────────────────────────────

export type TicketKind = "ORDER" | "CANCEL" | "REMIND" | "NOTICE";

export interface TicketLine {
  name: string;
  quantity: number;
  unit: string;
  modifiers: string[];
  note: string | null;
  priority: boolean;
  takeaway: boolean;
  combo: string | null; // thuộc combo nào
}

export interface TicketContent {
  screenEnabled?: boolean;
  printEnabled?: boolean;
  orderCode: string;
  orderType: string;
  tables: string;
  queueNumber: number | null;
  app?: string | null; // đơn từ app: "GrabFood · GF-123" (phiếu in trước 2.7 không có)
  guestCount: number;
  staff: string | null;
  station: string;
  at: string; // ISO
  reason: string | null;
  items: TicketLine[];
}

const KIND_TITLE: Record<Exclude<TicketKind, "ORDER" | "CANCEL">, string> = {
  REMIND: "NHẮC MÓN",
  NOTICE: "THÔNG BÁO",
};

const STAFF_LABEL: Record<TicketKind, string> = {
  ORDER: "Người gọi",
  CANCEL: "Người hủy",
  REMIND: "Người nhắc",
  NOTICE: "Người báo",
};

/** Tiêu đề phiếu: phiếu chế biến và phiếu hủy lấy theo mẫu, nhắc món và thông báo cố định. */
export function ticketTitle(kind: TicketKind, o: KitchenOptions): string {
  if (kind === "ORDER" || kind === "CANCEL")
    return o.title || (kind === "ORDER" ? "PHIẾU CHẾ BIẾN" : "HỦY MÓN");
  return KIND_TITLE[kind];
}

export function kitchenTicketDoc(
  kind: TicketKind,
  c: TicketContent,
  o: KitchenOptions,
  opts: { reprint?: boolean } = {},
): PrintDoc {
  const d = new Date(c.at);
  const time = formatDateTime(d).replace(/^(\d{2}\/\d{2})\/\d{4} (.+)$/, "$2 $1");
  const where = c.tables || c.app || (c.queueNumber ? `Mang về · Số ${c.queueNumber}` : "Mang về");
  const title = ticketTitle(kind, o);
  const blocks: PrintBlock[] = [
    kind === "ORDER"
      ? heading(title, 24)
      : { type: "text", text: title, align: "center", size: 32, bold: true, invert: true },
  ];
  if (o.showStation)
    blocks.push({ type: "text", text: c.station, align: "center", size: 22, bold: true });
  blocks.push({ type: "text", text: where, align: "center", size: 42, bold: true });
  // Phiếu báo chuyển, ghép, tách bàn (1B.1.9): nội dung báo in to ngay dưới tên bàn
  if (kind === "NOTICE" && c.reason)
    blocks.push({ type: "text", text: c.reason, align: "center", size: 28, bold: true });
  const left = [o.showOrderCode ? c.orderCode : "", o.showGuestCount ? `${c.guestCount} khách` : ""]
    .filter(Boolean)
    .join(" · ");
  const right = o.showTime ? time : "";
  if (left || right) blocks.push({ type: "row", left, right, size: 20 });
  if (o.showStaff && c.staff)
    blocks.push({
      type: "text",
      text: `${STAFF_LABEL[kind]}: ${c.staff}`,
      size: 20,
    });
  if (opts.reprint)
    blocks.push({ type: "text", text: "(IN LẠI)", align: "center", size: 22, bold: true });
  blocks.push({ type: "divider", style: "solid" });
  for (const [index, it] of c.items.entries()) {
    if (index) blocks.push({ type: "divider" });
    const flags = [it.priority ? "ƯU TIÊN" : "", it.takeaway ? "MANG VỀ" : ""]
      .filter(Boolean)
      .join(" · ");
    if (flags) blocks.push({ type: "text", text: flags, size: 20, bold: true, invert: true });
    blocks.push({
      type: "cols",
      table: "kitchen",
      size: 30,
      bold: true,
      cols: [
        { text: qtyText(it.quantity), width: 16, align: "center" },
        { text: it.unit === "kg" ? `${it.name} (kg)` : it.name, width: 84 },
      ],
    });
    if (o.showComboName && it.combo)
      blocks.push({ type: "text", text: `thuộc ${it.combo}`, indent: 24, size: 20 });
    if (o.showModifiers)
      for (const m of it.modifiers)
        blocks.push({ type: "text", text: `+ ${m}`, indent: 24, size: 23 });
    if (o.showNotes && it.note)
      blocks.push({ type: "text", text: `* ${it.note}`, indent: 24, size: 23, bold: true });
  }
  if (c.reason && kind !== "NOTICE") {
    blocks.push({ type: "divider", style: "dashed" });
    blocks.push({ type: "text", text: `Lý do: ${c.reason}`, size: 22, bold: true });
  }
  return { title: `${title} ${c.station} · ${c.orderCode}`, blocks: scaled(blocks, o.fontScale) };
}

// ───────────────────────────── Phiếu bàn giao ca ─────────────────────────────

export interface ShiftData {
  deposits?: ShiftDeposits;
  foreign?: {
    code: string;
    expected: number;
    counted?: number;
    converted: number;
    change: number;
  }[];
  code: string; // mã ca
  cashier: string; // người mở ca
  collectors?: string[];
  closedBy?: string | null; // người kết ca (khác người mở thì in thêm)
  openedAt: string; // ISO
  closedAt: string | null;
  receiptCount: number;
  revenue: number; // doanh thu (tổng các hóa đơn)
  discountTotal: number;
  payments: { label: string; amount: number }[]; // theo hình thức
  cards?: { terminal: string; amount: number; slip: number | null }[]; // đối chiếu thẻ theo máy POS
  openingCash: number;
  cashSales?: number; // tiền mặt thu trong ca
  cashVoids?: number; // tiền mặt ca trước hủy trong ca này
  cashRefunds?: number; // tiền mặt hoàn cho khách trong ca (2.2)
  refunds?: { label: string; amount: number }[]; // hoàn tiền theo hình thức
  cashIn: { label: string; amount: number }[]; // phiếu thu
  cashOut: { label: string; amount: number }[]; // phiếu chi
  expectedCash: number; // tiền mặt lý thuyết
  countedCash: number | null; // tiền đếm được
  diffReason?: string | null;
  cancelledItems: number;
  cancelledOrders: number;
  note?: string | null;
  reprint?: boolean;
}

export function shiftDoc(data: ShiftData, o: ShiftOptions, store: StoreInfo): PrintDoc {
  const b: PrintBlock[] = [];
  if (o.showStoreName && store.name)
    b.push({ type: "text", text: store.name, align: "center", size: 26, bold: true });
  if (o.title) b.push(heading(o.title));
  if (data.reprint) b.push({ type: "text", text: "(IN LẠI)", align: "center", size: 20 });
  b.push({
    type: "row",
    left: /^(Ca |CA-)/.test(data.code) ? data.code : `Ca ${data.code}`,
    right: o.showCashier && !data.collectors?.length ? data.cashier : "",
    size: 22,
    bold: true,
  });
  if (o.showCashier && data.collectors?.length) {
    b.push({ type: "row", left: "Người mở ca", right: data.cashier, size: 20 });
    for (const name of data.collectors) {
      b.push({ type: "row", left: "Người thu tiền", right: name, size: 20 });
    }
  }
  if (o.showCashier && data.closedBy && data.closedBy !== data.cashier)
    b.push({ type: "row", left: "Người kết ca", right: data.closedBy, size: 20 });
  if (o.showTime) {
    b.push({ type: "row", left: "Mở ca", right: formatDateTime(data.openedAt), size: 20 });
    b.push({
      type: "row",
      left: "Kết ca",
      right: data.closedAt ? formatDateTime(data.closedAt) : "chưa kết",
      size: 20,
    });
  }
  if (o.showSales) {
    b.push({ type: "divider", style: "solid" });
    b.push({ type: "row", left: "Số hóa đơn", right: String(data.receiptCount), size: 22 });
    b.push({
      type: "row",
      left: "Doanh thu",
      right: formatMoney(data.revenue),
      size: 22,
      bold: true,
    });
    if (data.discountTotal)
      b.push({
        type: "row",
        left: "Đã giảm giá",
        right: formatMoney(data.discountTotal),
        size: 22,
      });
    const refunded = (data.refunds ?? []).reduce((s, r) => s + r.amount, 0);
    if (refunded) {
      b.push({ type: "row", left: "Hoàn tiền", right: minus(refunded), size: 22 });
      b.push({
        type: "row",
        left: "Doanh thu thuần",
        right: formatMoney(data.revenue - refunded),
        size: 22,
        bold: true,
      });
    }
  }
  const appliedDeposit = hasAppliedDeposit(data.deposits);
  if (
    o.showPaymentMethods &&
    (data.payments.length || data.refunds?.length || data.cards?.length)
  ) {
    b.push(heading(appliedDeposit ? "Thanh toán ngoài cọc" : "Hình thức thanh toán", 20));
    for (const p of data.payments)
      b.push({ type: "row", left: p.label, right: formatMoney(p.amount), size: 22 });
    for (const r of data.refunds ?? [])
      b.push({ type: "row", left: `Hoàn ${r.label}`, right: minus(r.amount), size: 22 });
    // Đối chiếu tiền thẻ với phiếu tổng kết của từng máy POS (1B.3.15)
    for (const c of data.cards ?? []) {
      b.push({ type: "row", left: `· ${c.terminal}`, right: formatMoney(c.amount), size: 20 });
      if (c.slip != null)
        b.push({
          type: "row",
          left: "  Phiếu máy POS",
          right:
            c.slip === c.amount
              ? `${formatMoney(c.slip)} · khớp`
              : `${formatMoney(c.slip)} · lệch ${signed(c.slip - c.amount)}`,
          size: 20,
        });
    }
  }
  const deposits = shiftDepositRows(data.deposits, o.showCashTransactions, o.showPaymentMethods);
  const held = o.showCashTransactions ? heldDepositRow(data.deposits) : null;
  if (deposits.length || held) {
    b.push(heading("Đối soát tiền cọc", 20));
    for (const row of deposits) {
      b.push({
        type: "row",
        left: row.label,
        right: row.amount < 0 ? minus(-row.amount) : formatMoney(row.amount),
        bold: row.bold,
        size: row.bold ? 22 : 20,
      });
    }
    if (o.showPaymentMethods && appliedDeposit)
      b.push({
        type: "text",
        text: DEPOSIT_NOTE,
        size: 18,
        align: "center",
      });
    if (held) {
      if (deposits.length) b.push({ type: "divider", style: "dashed" });
      b.push({
        type: "row",
        left: held.label,
        right: formatMoney(held.amount),
        caption: held.caption,
        bold: true,
        size: 24,
      });
    }
  }
  if (o.showCashTransactions && (data.cashIn.length || data.cashOut.length)) {
    b.push(heading("Thu chi trong ca", 20));
    for (const t of data.cashIn)
      b.push({
        type: "row",
        left: `Thu: ${t.label}`,
        right: `+${formatMoney(t.amount)}`,
        size: 20,
      });
    for (const t of data.cashOut)
      b.push({ type: "row", left: `Chi: ${t.label}`, right: minus(t.amount), size: 20 });
  }
  if (o.showCashCount) {
    b.push(heading("Đối chiếu tiền mặt", 20));
    b.push({ type: "row", left: "Tiền đầu ca", right: formatMoney(data.openingCash), size: 22 });
    if (data.cashSales != null)
      b.push({
        type: "row",
        left: "Thu tiền mặt",
        right: `+${formatMoney(data.cashSales)}`,
        size: 22,
      });
    if (data.cashVoids)
      b.push({
        type: "row",
        left: "Hủy khoản ca trước",
        right: minus(data.cashVoids),
        size: 22,
      });
    if (data.cashRefunds)
      b.push({ type: "row", left: "Hoàn tiền mặt", right: minus(data.cashRefunds), size: 22 });
    if (data.cashIn.length || data.cashOut.length) {
      const net =
        data.cashIn.reduce((s, t) => s + t.amount, 0) -
        data.cashOut.reduce((s, t) => s + t.amount, 0);
      b.push({ type: "row", left: "Phiếu thu − phiếu chi", right: signed(net), size: 22 });
    }
    b.push({
      type: "row",
      left: "Tiền mặt lý thuyết",
      right: formatMoney(data.expectedCash),
      size: 22,
      bold: true,
    });
    for (const f of data.foreign ?? []) {
      b.push({ type: "row", left: "Lý thuyết", right: foreignText(f.expected, f.code) });
      if (f.counted != null)
        b.push({ type: "row", left: "Thực đếm", right: foreignText(f.counted, f.code) });
    }
    if (data.countedCash != null) {
      b.push({
        type: "row",
        left: "Tiền đếm được",
        right: formatMoney(data.countedCash),
        size: 22,
      });
      const diff = data.countedCash - data.expectedCash;
      b.push(totalRow("Chênh lệch", diff === 0 ? "0" : signed(diff)));
      if (diff !== 0 && data.diffReason)
        b.push({ type: "text", text: `Lý do: ${data.diffReason}`, size: 20 });
    }
  }
  if (o.showCancellations && (data.cancelledItems || data.cancelledOrders)) {
    if (!o.showCashCount || data.countedCash == null || data.diffReason)
      b.push({ type: "divider", style: "dashed" });
    b.push({ type: "row", left: "Món hủy", right: String(data.cancelledItems), size: 20 });
    b.push({ type: "row", left: "Đơn hủy", right: String(data.cancelledOrders), size: 20 });
  }
  if (data.note) b.push({ type: "text", text: `Ghi chú: ${data.note}`, size: 20 });
  if (o.showSignatures) {
    b.push({ type: "divider", style: "solid" });
    b.push({
      type: "cols",
      size: 20,
      bold: true,
      cols: [
        { text: "Người giao", width: 50, align: "center" },
        { text: "Người nhận", width: 50, align: "center" },
      ],
    });
    b.push({ type: "space", height: 70 });
  }
  return { title: `Bàn giao ca ${data.code}`, blocks: scaled(b, o.fontScale) };
}

// ───────────────────────────── Phiếu thu, phiếu chi (1B.4.3) ─────────────────────────────

export interface CashVoucherData {
  kind: "IN" | "OUT";
  code: string;
  at: string; // ISO
  shift: string;
  cashier: string;
  category: string;
  amount: number;
  person: string | null;
  note: string | null;
  reprint?: boolean;
}

export function cashVoucherDoc(d: CashVoucherData, store: StoreInfo): PrintDoc {
  const title = d.kind === "IN" ? "PHIẾU THU" : "PHIẾU CHI";
  const b: PrintBlock[] = [];
  if (store.name) b.push({ type: "text", text: store.name, align: "center", size: 24, bold: true });
  b.push(heading(title));
  if (d.reprint) b.push({ type: "text", text: "(IN LẠI)", align: "center", size: 20 });
  b.push({ type: "row", left: d.code, right: formatDateTime(d.at), size: 20 });
  b.push({ type: "row", left: d.shift, right: d.cashier, size: 20 });
  b.push({ type: "divider" });
  b.push({ type: "row", left: "Loại", right: d.category, size: 22 });
  if (d.person)
    b.push({
      type: "row",
      left: d.kind === "IN" ? "Người nộp" : "Người nhận",
      right: d.person,
      size: 22,
    });
  if (d.note) b.push({ type: "text", text: `Ghi chú: ${d.note}`, size: 22 });
  b.push(totalRow("Số tiền", `${formatMoney(d.amount)}đ`));
  b.push({ type: "space", height: 10 });
  b.push({
    type: "cols",
    size: 20,
    bold: true,
    cols: [
      { text: "Người lập", width: 50, align: "center" },
      { text: d.kind === "IN" ? "Người nộp" : "Người nhận", width: 50, align: "center" },
    ],
  });
  b.push({ type: "space", height: 70 });
  return { title: `${title} ${d.code}`, blocks: b };
}

// ───────────────────────────── Phiếu hoàn tiền (2.2.5) ─────────────────────────────

export interface RefundSlipData {
  code: string;
  at: string; // ISO
  shift: string;
  by: string;
  approvedBy: string | null;
  orderCode: string;
  orderAt: string | null; // lúc thu đủ hóa đơn gốc
  items: { name: string; unit: string; quantity: number; amount: number; kind: string }[];
  amount: number;
  method: string;
  reason: string;
  reprint?: boolean;
}

export function refundDoc(d: RefundSlipData, store: StoreInfo): PrintDoc {
  const b: PrintBlock[] = [];
  if (store.name) b.push({ type: "text", text: store.name, align: "center", size: 24, bold: true });
  if (store.address) b.push({ type: "text", text: store.address, align: "center", size: 18 });
  b.push(heading("PHIẾU HOÀN TIỀN"));
  if (d.reprint) b.push({ type: "text", text: "(IN LẠI)", align: "center", size: 20 });
  b.push({ type: "row", left: d.code, right: formatDateTime(d.at), size: 20 });
  b.push({ type: "row", left: d.shift, right: d.by, size: 20 });
  if (d.approvedBy) b.push({ type: "row", left: "Người duyệt", right: d.approvedBy, size: 20 });
  b.push({
    type: "row",
    left: "Hóa đơn gốc",
    right: d.orderAt ? `${d.orderCode} · ${formatDateTime(d.orderAt)}` : d.orderCode,
    size: 20,
  });
  b.push({ type: "divider" });
  for (const i of d.items) {
    const left =
      i.kind === "ITEM"
        ? `${qtyText(i.quantity)}${i.unit && !Number.isInteger(i.quantity) ? ` ${i.unit}` : ""} ${i.name}`
        : i.name;
    b.push({ type: "row", left, right: minus(i.amount), size: 22 });
  }
  b.push(totalRow("Tiền hoàn", `${formatMoney(d.amount)}đ`));
  b.push({ type: "row", left: "Hoàn bằng", right: d.method, size: 22 });
  b.push({ type: "text", text: `Lý do: ${d.reason}`, size: 22 });
  b.push({ type: "space", height: 10 });
  b.push({
    type: "cols",
    size: 20,
    bold: true,
    cols: [
      { text: "Người lập", width: 50, align: "center" },
      { text: "Khách nhận tiền", width: 50, align: "center" },
    ],
  });
  b.push({ type: "space", height: 70 });
  return { title: `PHIẾU HOÀN TIỀN ${d.code}`, blocks: b };
}

// ───────────────────────────── Báo cáo ngày, báo cáo ca (1B.5.2, 1B.5.3) ─────────────────────────────

/** In báo cáo ra máy in hóa đơn (khổ giấy cuộn): tổng hợp, hình thức, ca, thu chi, hủy món, hàng hóa. */
export function salesReportDoc(r: SalesReport, store: StoreInfo): PrintDoc {
  const b: PrintBlock[] = [];
  const title = r.kind === "shift" ? "BÁO CÁO CA" : "BÁO CÁO CUỐI NGÀY";
  if (store.name) b.push({ type: "text", text: store.name, align: "center", size: 24, bold: true });
  b.push({ type: "text", text: title, align: "center", size: 30, bold: true });
  b.push({ type: "text", text: r.title, align: "center", size: 20 });
  b.push({
    type: "text",
    text: `In lúc ${formatDateTime(r.generatedAt)}`,
    align: "center",
    size: 18,
  });
  b.push({ type: "divider" });
  b.push({ type: "row", left: "Doanh thu", right: formatMoney(r.revenue), size: 26, bold: true });
  b.push({
    type: "row",
    left: "Số hóa đơn · khách",
    right: `${r.receipts} · ${r.guests}`,
    size: 22,
  });
  if (r.receipts)
    b.push({
      type: "row",
      left: "Trung bình / hóa đơn",
      right: formatMoney(Math.round(r.revenue / r.receipts)),
      size: 22,
    });
  b.push({ type: "divider", style: "dashed" });
  b.push({ type: "text", text: "Theo hình thức", size: 22, bold: true });
  if (!r.byMethod.length) b.push({ type: "text", text: "Chưa có khoản thu", size: 20 });
  for (const m of r.byMethod)
    b.push({ type: "row", left: `${m.name} (${m.count})`, right: formatMoney(m.amount), size: 22 });
  if (r.byType.length > 1) {
    b.push({ type: "text", text: "Theo loại đơn", size: 22, bold: true });
    for (const t of r.byType)
      b.push({
        type: "row",
        left: `${t.label} (${t.count})`,
        right: formatMoney(t.amount),
        size: 22,
      });
  }
  b.push({ type: "divider", style: "dashed" });
  b.push({ type: "row", left: "Tiền hàng", right: formatMoney(r.gross), size: 22 });
  if (r.itemDiscount)
    b.push({ type: "row", left: "Giảm giá món", right: minus(r.itemDiscount), size: 22 });
  if (r.orderDiscount)
    b.push({ type: "row", left: "Giảm giá cả đơn", right: minus(r.orderDiscount), size: 22 });
  if (r.surcharge) b.push({ type: "row", left: "Thu khác", right: signed(r.surcharge), size: 22 });
  if (r.taxAdded)
    b.push({ type: "row", left: "Thuế cộng thêm", right: signed(r.taxAdded), size: 22 });
  if (r.rounding) b.push({ type: "row", left: "Làm tròn", right: signed(r.rounding), size: 22 });
  b.push({ type: "row", left: "Doanh thu", right: formatMoney(r.revenue), size: 22, bold: true });
  if (r.taxTotal)
    b.push({ type: "row", left: "Trong đó thuế GTGT", right: formatMoney(r.taxTotal), size: 20 });
  if (r.refunds.count) {
    b.push({ type: "divider", style: "dashed" });
    b.push({ type: "text", text: `Hoàn tiền (${r.refunds.count} phiếu)`, size: 22, bold: true });
    for (const m of r.refunds.byMethod)
      b.push({ type: "row", left: `${m.name} (${m.count})`, right: minus(m.amount), size: 22 });
    b.push({
      type: "row",
      left: "Doanh thu thuần",
      right: formatMoney(r.netRevenue),
      size: 22,
      bold: true,
    });
  }
  if (r.cash) {
    b.push({ type: "divider", style: "dashed" });
    b.push({ type: "text", text: "Tiền mặt trong két", size: 22, bold: true });
    b.push({ type: "row", left: "Tiền đầu ca", right: formatMoney(r.cash.openingCash), size: 22 });
    b.push({ type: "row", left: "Thu tiền mặt", right: signed(r.cash.cashSales), size: 22 });
    if (r.cash.cashVoids)
      b.push({ type: "row", left: "Hủy khoản ca trước", right: minus(r.cash.cashVoids), size: 22 });
    if (r.cash.cashRefunds)
      b.push({ type: "row", left: "Hoàn tiền mặt", right: minus(r.cash.cashRefunds), size: 22 });
    b.push({
      type: "row",
      left: "Phiếu thu − phiếu chi",
      right: signed(r.cash.cashIn - r.cash.cashOut),
      size: 22,
    });
    b.push({
      type: "row",
      left: "Tiền mặt lý thuyết",
      right: formatMoney(r.cash.expectedCash),
      size: 22,
      bold: true,
    });
    if (r.cash.countedCash != null)
      b.push({
        type: "row",
        left: "Tiền đếm được",
        right: formatMoney(r.cash.countedCash),
        size: 22,
      });
    if (r.cash.difference != null)
      b.push({
        type: "row",
        left: "Chênh lệch",
        right: signed(r.cash.difference),
        size: 22,
        bold: true,
      });
  }
  if (r.kind === "day" && r.shifts.length) {
    b.push({ type: "divider", style: "dashed" });
    b.push({ type: "text", text: "Theo ca", size: 22, bold: true });
    for (const s of r.shifts) {
      b.push({
        type: "row",
        left: `${s.name.split(" · ")[0]} · ${s.openedBy}`,
        right: formatMoney(s.revenue),
        size: 22,
      });
      b.push({
        type: "row",
        left: `  ${s.receipts} hóa đơn`,
        right: s.difference == null ? "đang mở" : `lệch ${signed(s.difference)}`,
        size: 20,
      });
    }
  }
  if (r.vouchers.list.length) {
    b.push({ type: "divider", style: "dashed" });
    b.push({ type: "text", text: "Thu chi", size: 22, bold: true });
    for (const v of r.vouchers.list)
      b.push({
        type: "row",
        left: `${v.code} ${v.category}`,
        right: v.kind === "OUT" ? minus(v.amount) : signed(v.amount),
        size: 20,
      });
    b.push({
      type: "row",
      left: "Thu / chi",
      right: `${formatMoney(r.vouchers.in)} / ${formatMoney(r.vouchers.out)}`,
      size: 22,
    });
  }
  b.push({ type: "divider", style: "dashed" });
  b.push({
    type: "row",
    left: `Hủy món · ${r.cancels.count} lần`,
    right: formatMoney(r.cancels.amount),
    size: 22,
    bold: true,
  });
  for (const c of r.cancels.byReason)
    b.push({
      type: "row",
      left: `  ${c.reason} (${c.count})`,
      right: formatMoney(c.amount),
      size: 20,
    });
  if (r.cancelledOrders.length)
    b.push({ type: "row", left: "Đơn hủy", right: String(r.cancelledOrders.length), size: 22 });
  if (r.items.length) {
    b.push({ type: "divider", style: "dashed" });
    b.push({ type: "text", text: "Hàng hóa bán ra", size: 22, bold: true });
    for (const i of r.items) {
      if (!i.qty) continue;
      b.push({
        type: "cols",
        table: "items",
        size: 20,
        cols: [
          { text: i.name, width: 56 },
          {
            text: i.byWeight ? `${qtyText(i.qty / 1000)}${i.unit}` : qtyText(i.qty / 1000),
            width: 16,
            align: "right",
          },
          { text: formatMoney(i.amount), width: 28, align: "right" },
        ],
      });
    }
  }
  b.push({ type: "space", height: 40 });
  return { title: `${title} ${r.title}`, blocks: b };
}
