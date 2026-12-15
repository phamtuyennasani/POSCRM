import "server-only";
import ExcelJS from "exceljs";
import { formatDateTime, formatDayKey, formatQty } from "@/lib/format";
import { CASH_KIND_LABEL } from "@/modules/shifts/shared";
import type { RefundRow } from "@/modules/refunds/shared";
import {
  INVOICE_STATUS_LABEL,
  ORDER_TYPE_LABEL,
  type InvoiceRow,
  type SalesReport,
} from "./shared";

// Xuất Excel danh sách hóa đơn (1B.5.1), báo cáo ngày, ca (1B.5.2, 1B.5.3), phiếu hoàn tiền (2.2.5).

const MONEY = "#,##0";

function sheet(wb: ExcelJS.Workbook, name: string, columns: Partial<ExcelJS.Column>[]) {
  const ws = wb.addWorksheet(name);
  ws.columns = columns;
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  for (const c of columns) if (c.style?.numFmt) ws.getColumn(c.key!).numFmt = c.style.numFmt;
  return ws;
}

const money = (header: string, key: string, width = 14): Partial<ExcelJS.Column> => ({
  header,
  key,
  width,
  style: { numFmt: MONEY },
});

export async function invoicesWorkbook(rows: InvoiceRow[]) {
  const wb = new ExcelJS.Workbook();
  const ws = sheet(wb, "Hóa đơn", [
    { header: "Mã", key: "code", width: 14 },
    { header: "Ngày bán hàng", key: "day", width: 14 },
    { header: "Giờ đóng đơn", key: "at", width: 18 },
    { header: "Trạng thái", key: "status", width: 12 },
    { header: "Loại đơn", key: "type", width: 10 },
    { header: "Bàn", key: "label", width: 18 },
    { header: "Số khách", key: "guests", width: 9 },
    { header: "Ca", key: "shift", width: 14 },
    { header: "Thu ngân", key: "cashier", width: 14 },
    { header: "Nhân viên", key: "staff", width: 14 },
    { header: "Hình thức", key: "methods", width: 24 },
    money("Tiền hàng", "items"),
    money("Giảm giá", "discount", 12),
    money("Thu khác", "surcharge", 12),
    money("Thuế", "tax", 12),
    money("Làm tròn", "rounding", 10),
    money("Tổng", "total"),
    money("Đã hoàn", "refunded", 12),
    { header: "Hóa đơn điện tử", key: "einvoice", width: 20 },
    { header: "Ghi chú", key: "note", width: 30 },
  ]);
  for (const r of rows) {
    const done = r.status === "COMPLETED";
    ws.addRow({
      code: r.code,
      day: formatDayKey(r.businessDay),
      at: formatDateTime(r.closedAt),
      status: INVOICE_STATUS_LABEL[r.status],
      type: ORDER_TYPE_LABEL[r.type] ?? r.type,
      label: r.label,
      guests: r.guests,
      shift: r.shift ?? "",
      cashier: r.cashier ?? "",
      staff: r.staff ?? "",
      methods: r.methods.join(" + "),
      items: done ? r.itemsTotal : null,
      discount: done ? r.discount : null,
      surcharge: done ? r.surcharge : null,
      tax: done ? r.tax : null,
      rounding: done ? r.rounding : null,
      total: done ? r.total : null,
      refunded: r.refunded || null,
      einvoice: r.einvoice ?? "",
      note: r.note ?? "",
    });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function reportWorkbook(r: SalesReport) {
  const wb = new ExcelJS.Workbook();
  const sum = sheet(wb, "Tổng hợp", [
    { header: r.title, key: "label", width: 36 },
    money("Số tiền", "value", 16),
  ]);
  const rows: [string, number | string][] = [
    ["Số hóa đơn", r.receipts],
    ["Số khách", r.guests],
    ["Tiền hàng (trước giảm giá món)", r.gross],
    ["Giảm giá món", -r.itemDiscount],
    ["Giảm giá cả đơn", -r.orderDiscount],
    ["Thu khác", r.surcharge],
    ["Thuế cộng thêm", r.taxAdded],
    ["Làm tròn", r.rounding],
    ["Doanh thu", r.revenue],
    ["Trong đó tiền thuế GTGT", r.taxTotal],
    [`Hoàn tiền (${r.refunds.count} phiếu)`, -r.refunds.amount],
    ["Doanh thu thuần", r.netRevenue],
    ["", ""],
    ...r.byMethod.map((m): [string, number] => [`${m.name} (${m.count} lần)`, m.amount]),
    ["", ""],
    ...r.byType.map((t): [string, number] => [`${t.label} (${t.count} hóa đơn)`, t.amount]),
    ["", ""],
    ["Phiếu thu", r.vouchers.in],
    ["Phiếu chi", -r.vouchers.out],
    [`Hủy món (${r.cancels.count} lần)`, r.cancels.amount],
    ["Đơn hủy", r.cancelledOrders.length],
  ];
  if (r.cash) {
    rows.push(
      ["", ""],
      ["Tiền đầu ca", r.cash.openingCash],
      ["Thu tiền mặt", r.cash.cashSales],
      ["Hủy khoản tiền mặt ca trước", -r.cash.cashVoids],
      ["Hoàn tiền mặt", -r.cash.cashRefunds],
      ["Tiền mặt lý thuyết", r.cash.expectedCash],
    );
    if (r.cash.countedCash != null) rows.push(["Tiền đếm được", r.cash.countedCash]);
    if (r.cash.difference != null) rows.push(["Chênh lệch", r.cash.difference]);
  }
  for (const [label, value] of rows) sum.addRow({ label, value });
  sum.getRow(1).font = { bold: true };

  const items = sheet(wb, "Hàng hóa", [
    { header: "Món", key: "name", width: 34 },
    { header: "Đơn vị", key: "unit", width: 10 },
    { header: "Số lượng", key: "qty", width: 12 },
    money("Thành tiền", "amount"),
    { header: "Số lượng hủy", key: "cqty", width: 12 },
    money("Tiền món hủy", "camount"),
  ]);
  for (const i of r.items)
    items.addRow({
      name: i.name,
      unit: i.unit,
      qty: formatQty(i.qty),
      amount: i.amount,
      cqty: i.cancelledQty ? formatQty(i.cancelledQty) : "",
      camount: i.cancelledAmount || null,
    });

  if (r.shifts.length) {
    const sh = sheet(wb, "Theo ca", [
      { header: "Ca", key: "name", width: 16 },
      { header: "Người mở", key: "openedBy", width: 14 },
      { header: "Người kết", key: "closedBy", width: 14 },
      { header: "Mở lúc", key: "openedAt", width: 18 },
      { header: "Kết lúc", key: "closedAt", width: 18 },
      { header: "Hóa đơn", key: "receipts", width: 9 },
      money("Doanh thu", "revenue"),
      money("Tiền mặt lý thuyết", "expected", 18),
      money("Đếm thực tế", "counted"),
      money("Chênh lệch", "diff", 12),
    ]);
    for (const s of r.shifts)
      sh.addRow({
        name: s.name,
        openedBy: s.openedBy,
        closedBy: s.closedBy ?? "Đang mở",
        openedAt: formatDateTime(s.openedAt),
        closedAt: s.closedAt ? formatDateTime(s.closedAt) : "",
        receipts: s.receipts,
        revenue: s.revenue,
        expected: s.expectedCash,
        counted: s.countedCash,
        diff: s.difference,
      });
  }

  const cash = sheet(wb, "Thu chi", [
    { header: "Phiếu", key: "code", width: 12 },
    { header: "Loại phiếu", key: "kind", width: 11 },
    { header: "Lý do", key: "category", width: 28 },
    money("Số tiền", "amount"),
    { header: "Người nộp, nhận", key: "person", width: 18 },
    { header: "Ghi chú", key: "note", width: 26 },
    { header: "Lúc", key: "at", width: 18 },
    { header: "Người lập", key: "by", width: 14 },
  ]);
  for (const v of r.vouchers.list)
    cash.addRow({
      code: v.code,
      kind: CASH_KIND_LABEL[v.kind],
      category: v.category,
      amount: v.kind === "OUT" ? -v.amount : v.amount,
      person: v.person ?? "",
      note: v.note ?? "",
      at: formatDateTime(v.at),
      by: v.by,
    });

  if (r.refunds.list.length) {
    const refunds = sheet(wb, "Hoàn tiền", [
      { header: "Phiếu", key: "code", width: 12 },
      { header: "Hóa đơn gốc", key: "order", width: 14 },
      { header: "Lúc", key: "at", width: 18 },
      money("Số tiền", "amount"),
      { header: "Hoàn bằng", key: "method", width: 16 },
      { header: "Người lập", key: "by", width: 14 },
      { header: "Lý do", key: "reason", width: 30 },
    ]);
    for (const x of r.refunds.list)
      refunds.addRow({
        code: x.code,
        order: x.order,
        at: formatDateTime(x.at),
        amount: -x.amount,
        method: x.method,
        by: x.by,
        reason: x.reason,
      });
  }

  const cancels = sheet(wb, "Hủy món", [
    { header: "Lúc", key: "at", width: 18 },
    { header: "Đơn", key: "order", width: 14 },
    { header: "Bàn", key: "label", width: 14 },
    { header: "Món", key: "name", width: 28 },
    { header: "Số lượng", key: "qty", width: 10 },
    money("Giá trị", "amount", 12),
    { header: "Lý do", key: "reason", width: 26 },
    { header: "Người hủy", key: "by", width: 14 },
    { header: "Người duyệt", key: "approvedBy", width: 14 },
    { header: "Sau tạm tính", key: "after", width: 12 },
  ]);
  for (const c of r.cancels.lines)
    cancels.addRow({
      at: formatDateTime(c.at),
      order: c.order,
      label: c.label,
      name: c.name,
      qty: formatQty(c.qty),
      amount: c.amount,
      reason: c.reason,
      by: c.by ?? "",
      approvedBy: c.approvedBy ?? "",
      after: c.afterProvisional ? "Có" : "",
    });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function refundsWorkbook(rows: RefundRow[]) {
  const wb = new ExcelJS.Workbook();
  const ws = sheet(wb, "Phiếu hoàn tiền", [
    { header: "Phiếu", key: "code", width: 12 },
    { header: "Hóa đơn gốc", key: "order", width: 14 },
    { header: "Ngày bán hàng", key: "day", width: 14 },
    { header: "Lúc", key: "at", width: 18 },
    { header: "Ca", key: "shift", width: 14 },
    { header: "Món hoàn", key: "summary", width: 36 },
    money("Số tiền", "amount"),
    { header: "Hoàn bằng", key: "method", width: 16 },
    { header: "Người làm", key: "by", width: 14 },
    { header: "Người duyệt", key: "approvedBy", width: 14 },
    { header: "Lý do", key: "reason", width: 30 },
    { header: "Hóa đơn điện tử", key: "einvoice", width: 24 },
  ]);
  for (const r of rows)
    ws.addRow({
      code: r.code,
      order: r.orderCode,
      day: formatDayKey(r.businessDay),
      at: formatDateTime(r.at),
      shift: r.shift,
      summary: r.summary,
      amount: r.amount,
      method: r.method,
      by: r.by,
      approvedBy: r.approvedBy ?? "",
      reason: r.reason,
      einvoice: r.einvoice.label,
    });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
