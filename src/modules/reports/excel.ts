import "server-only";
import ExcelJS from "exceljs";
import { formatDateTime, formatDayKey, formatQty } from "@/lib/format";
import { CASH_KIND_LABEL } from "@/modules/shifts/shared";
import type { RefundRow } from "@/modules/refunds/shared";
import type { ReconLine, ReconReport } from "@/modules/app-orders/shared";
import {
  INVOICE_STATUS_LABEL,
  ORDER_TYPE_LABEL,
  type InvoiceRow,
  type SalesReport,
} from "./shared";

// Xuất Excel danh sách hóa đơn (1B.5.1), báo cáo ngày, ca (1B.5.2, 1B.5.3), phiếu hoàn tiền (2.2.5),
// đối soát app (2.7.4).

const MONEY = "#,##0";

export function sheet(wb: ExcelJS.Workbook, name: string, columns: Partial<ExcelJS.Column>[]) {
  const ws = wb.addWorksheet(name);
  ws.columns = columns;
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  for (const c of columns) if (c.style?.numFmt) ws.getColumn(c.key!).numFmt = c.style.numFmt;
  return ws;
}

export const money = (header: string, key: string, width = 14): Partial<ExcelJS.Column> => ({
  header,
  key,
  width,
  style: { numFmt: MONEY },
});

/** Tên chi nhánh theo mã. Chỉ truyền khi tệp gộp nhiều chi nhánh: các trang tính chi tiết có thêm cột "Chi nhánh". */
export type BranchLabel = (id: string) => string;

export const branchColumns = (name?: BranchLabel): Partial<ExcelJS.Column>[] =>
  name ? [{ header: "Chi nhánh", key: "branch", width: 22 }] : [];

/** Ô "Chi nhánh" của một dòng; dòng tổng không thuộc nơi nào thì để trống. */
export const branchCell = (name: BranchLabel | undefined, row: object) => {
  const id = (row as { branchId?: string }).branchId;
  return name && id ? name(id) : "";
};

export async function invoicesWorkbook(rows: InvoiceRow[], branchName?: BranchLabel) {
  const wb = new ExcelJS.Workbook();
  const ws = sheet(wb, "Hóa đơn", [
    ...branchColumns(branchName),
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
      branch: branchCell(branchName, r),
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

export async function reportWorkbook(r: SalesReport, branchName?: BranchLabel) {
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
      ...branchColumns(branchName),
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
        branch: branchCell(branchName, s),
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
    ...branchColumns(branchName),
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
      branch: branchCell(branchName, v),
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
      ...branchColumns(branchName),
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
        branch: branchCell(branchName, x),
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
    ...branchColumns(branchName),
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
      branch: branchCell(branchName, c),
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

export async function refundsWorkbook(rows: RefundRow[], branchName?: BranchLabel) {
  const wb = new ExcelJS.Workbook();
  const ws = sheet(wb, "Phiếu hoàn tiền", [
    ...branchColumns(branchName),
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
      branch: branchCell(branchName, r),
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

/** Đối soát app (2.7.4): tổng theo app, từng đơn để dò với bảng kê của app, các lần nhận. */
export async function reconWorkbook(
  report: ReconReport,
  lines: ReconLine[],
  branchName?: BranchLabel,
) {
  const wb = new ExcelJS.Workbook();
  const sums = sheet(wb, "Theo app", [
    ...branchColumns(branchName),
    { header: "App", key: "name", width: 20 },
    { header: "Số đơn", key: "orders", width: 9 },
    money("Doanh thu theo giá kênh", "gross", 24),
    money("Hoàn tiền", "refunds", 12),
    money("Chiết khấu", "commission"),
    money("Phí", "fee", 12),
    money("Phải nhận", "net"),
    money("Đã nhận", "settled"),
    money("Còn lại", "remaining"),
  ]);
  for (const c of [...report.channels, { ...report.total, name: "Tổng" }])
    sums.addRow({
      ...c,
      branch: branchCell(branchName, c),
      refunds: -c.refunds,
      commission: -c.commission,
      fee: -c.fee,
    });
  sums.lastRow!.font = { bold: true };

  const ws = sheet(wb, "Từng đơn", [
    ...branchColumns(branchName),
    { header: "App", key: "channel", width: 16 },
    { header: "Mã đơn app", key: "app", width: 18 },
    { header: "Đơn", key: "order", width: 14 },
    { header: "Loại", key: "kind", width: 12 },
    { header: "Ngày bán hàng", key: "day", width: 14 },
    { header: "Lúc", key: "at", width: 18 },
    money("App đối soát", "amount"),
    { header: "% chiết khấu", key: "rate", width: 12 },
    money("Chiết khấu", "commission", 12),
    money("Phí", "fee", 10),
    money("Phải nhận", "net"),
    { header: "Đã nhận ở", key: "receipt", width: 12 },
  ]);
  for (const l of lines)
    ws.addRow({
      branch: branchCell(branchName, l),
      channel: l.channel,
      app: l.appOrderCode,
      order: l.orderCode,
      kind: l.kind === "REFUND" ? `Hoàn ${l.refundCode ?? ""}`.trim() : "Đơn",
      day: formatDayKey(l.businessDay),
      at: formatDateTime(l.at),
      amount: l.amount,
      rate: l.commissionBp / 100,
      commission: -l.commission,
      fee: -l.fee,
      net: l.net,
      receipt: l.receipt?.code ?? "",
    });

  const rs = sheet(wb, "Lần nhận", [
    { header: "Mã", key: "code", width: 12 },
    { header: "App", key: "channel", width: 16 },
    { header: "Đơn từ ngày", key: "from", width: 13 },
    { header: "Đến ngày", key: "to", width: 13 },
    { header: "Số dòng", key: "count", width: 9 },
    money("Phải nhận", "expected"),
    money("App chuyển", "received"),
    money("Lệch", "difference", 12),
    { header: "Ngày nhận", key: "day", width: 13 },
    { header: "Ghi chú", key: "note", width: 34 },
    { header: "Người ghi", key: "by", width: 16 },
    { header: "Trạng thái", key: "state", width: 30 },
  ]);
  for (const r of report.receipts)
    rs.addRow({
      code: r.code,
      channel: r.channel,
      from: formatDayKey(r.dayFrom),
      to: formatDayKey(r.dayTo),
      count: r.lineCount,
      expected: r.expected,
      received: r.received,
      difference: r.difference,
      day: formatDayKey(r.receivedDay),
      note: r.note ?? "",
      by: r.by,
      state: r.voided ? `Đã hủy: ${r.voided.reason}` : "Đã nhận",
    });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
