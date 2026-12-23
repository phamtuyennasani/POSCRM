import "server-only";
import ExcelJS from "exceljs";
import { formatDateTime, formatDayKey } from "@/lib/format";
import { branchCell, branchColumns, money, sheet, type BranchLabel } from "./excel";
import {
  ANOMALY_TITLE,
  hourText,
  RATE_BASES,
  RATE_BASIS_LABEL,
  WEEKDAY_LABEL,
  type AnomalyReport,
  type LossGroup,
  type LossLine,
  type LossPart,
  type LossReport,
  type SalesAnalysis,
  type TimeRow,
} from "./ops-shared";

// Xuất Excel các báo cáo vận hành (2.10): mỗi cách xem một trang tính, dòng cuối là tổng.

const PERCENT = "0.0%";
const ratio = (a: number, b: number) => (b > 0 ? a / b : 0);
const buffer = async (wb: ExcelJS.Workbook) => Buffer.from(await wb.xlsx.writeBuffer());

function totalRow(ws: ExcelJS.Worksheet, row: Record<string, unknown>) {
  ws.addRow(row).font = { bold: true };
}

function timeSheet(
  wb: ExcelJS.Workbook,
  name: string,
  first: string,
  rows: TimeRow[],
  label: (r: TimeRow) => string,
  opts: { refunds?: boolean; average?: boolean },
) {
  const ws = sheet(wb, name, [
    { header: first, key: "label", width: 18 },
    { header: "Hóa đơn", key: "receipts", width: 10 },
    { header: "Khách", key: "guests", width: 9 },
    money("Doanh thu", "revenue", 16),
    ...(opts.refunds ? [money("Hoàn tiền", "refunds"), money("Doanh thu thuần", "net", 17)] : []),
    ...(opts.average
      ? [{ header: "Số ngày", key: "days", width: 9 }, money("Trung bình mỗi ngày", "average", 20)]
      : []),
  ]);
  for (const r of rows)
    ws.addRow({
      label: label(r),
      receipts: r.receipts,
      guests: r.guests,
      revenue: r.revenue,
      refunds: -r.refunds,
      net: r.revenue - r.refunds,
      days: r.days,
      average: r.days ? Math.round(r.revenue / r.days) : 0,
    });
  const sum = (k: "receipts" | "guests" | "revenue" | "refunds") =>
    rows.reduce((a, r) => a + r[k], 0);
  totalRow(ws, {
    label: "Tổng",
    receipts: sum("receipts"),
    guests: sum("guests"),
    revenue: sum("revenue"),
    refunds: -sum("refunds"),
    net: sum("revenue") - sum("refunds"),
  });
}

export async function salesWorkbook(r: SalesAnalysis, branchName?: BranchLabel) {
  const wb = new ExcelJS.Workbook();
  timeSheet(wb, "Theo ngày", "Ngày bán hàng", r.byDay, (x) => formatDayKey(x.key), {
    refunds: true,
  });
  timeSheet(wb, "Theo giờ", "Giờ thu tiền", r.byHour, (x) => hourText(x.key), { average: true });
  timeSheet(wb, "Theo thứ", "Thứ", r.byWeekday, (x) => WEEKDAY_LABEL[Number(x.key)], {
    average: true,
  });
  timeSheet(wb, "Theo tháng", "Tháng", r.byMonth, (x) => `${x.key.slice(5)}/${x.key.slice(0, 4)}`, {
    refunds: true,
    average: true,
  });

  const staff = sheet(wb, "Nhân viên", [
    { header: "Nhân viên", key: "name", width: 22 },
    { header: "Đơn phụ trách", key: "receipts", width: 14 },
    { header: "Khách", key: "guests", width: 9 },
    money("Doanh thu", "revenue", 16),
    money("Tiền đã thu", "collected", 16),
  ]);
  for (const x of r.staff) staff.addRow(x);
  totalRow(staff, {
    name: "Tổng",
    receipts: r.total.receipts,
    guests: r.total.guests,
    revenue: r.total.revenue,
    collected: r.staff.reduce((a, x) => a + x.collected, 0),
  });

  const items = sheet(wb, "Món", [
    { header: "Món", key: "name", width: 32 },
    { header: "Nhóm", key: "group", width: 20 },
    { header: "Đơn vị", key: "unit", width: 10 },
    { header: "Số lượng", key: "qty", width: 10 },
    money("Giảm giá món", "discount"),
    money("Thành tiền", "amount", 16),
    { header: "Tỷ trọng", key: "share", width: 10, style: { numFmt: PERCENT } },
  ]);
  for (const x of r.items)
    items.addRow({ ...x, qty: x.qty / 1000, share: ratio(x.amount, r.total.itemsAmount) });
  totalRow(items, {
    name: "Tổng tiền hàng",
    discount: r.items.reduce((a, x) => a + x.discount, 0),
    amount: r.total.itemsAmount,
  });

  const tables = sheet(wb, "Phòng bàn", [
    ...branchColumns(branchName),
    { header: "Khu vực", key: "area", width: 18 },
    { header: "Bàn", key: "table", width: 14 },
    { header: "Hóa đơn", key: "receipts", width: 10 },
    { header: "Khách", key: "guests", width: 9 },
    money("Doanh thu", "revenue", 16),
    { header: "Ngồi trung bình (phút)", key: "minutes", width: 22 },
  ]);
  for (const x of r.tables)
    tables.addRow({
      ...x,
      branch: branchCell(branchName, x),
      table: x.table ?? "",
      minutes: x.receipts ? Math.round(x.minutes / x.receipts) : 0,
    });
  totalRow(tables, {
    area: "Tổng",
    receipts: r.total.receipts,
    guests: r.total.guests,
    revenue: r.total.revenue,
  });

  const channels = sheet(wb, "Kênh bán", [
    { header: "Kênh", key: "label", width: 20 },
    { header: "Hóa đơn", key: "receipts", width: 10 },
    money("Doanh thu", "revenue", 16),
    money("Hoàn tiền", "refunds"),
    money("Chiết khấu app", "commission", 16),
    money("Phí app", "fee", 12),
    money("Còn lại", "remain", 16),
    { header: "Còn lại / doanh thu", key: "rate", width: 19, style: { numFmt: PERCENT } },
  ]);
  const channelRow = (x: Omit<(typeof r.channels)[number], "key" | "app">) => ({
    label: x.label,
    receipts: x.receipts,
    revenue: x.revenue,
    refunds: -x.refunds,
    commission: -x.commission,
    fee: -x.fee,
    remain: x.remain,
    rate: ratio(x.remain, x.revenue),
  });
  for (const x of r.channels) channels.addRow(channelRow(x));
  totalRow(channels, channelRow({ label: "Tổng", ...r.total }));
  return buffer(wb);
}

function groupSheet(wb: ExcelJS.Workbook, name: string, p: LossPart) {
  const ws = sheet(wb, name, [
    { header: "Xem theo", key: "by", width: 14 },
    { header: "Tên", key: "name", width: 32 },
    { header: "Số lần", key: "count", width: 9 },
    money("Số tiền", "amount", 16),
  ]);
  const add = (by: string, rows: LossGroup[]) => rows.forEach((x) => ws.addRow({ by, ...x }));
  add("Lý do", p.byReason);
  add("Người làm", p.byUser);
  totalRow(ws, { by: "Tổng", count: p.count, amount: p.amount });
}

function lineSheet(
  wb: ExcelJS.Workbook,
  name: string,
  lines: LossLine[],
  byHeader: string,
  branchName?: BranchLabel,
) {
  const ws = sheet(wb, name, [
    ...branchColumns(branchName),
    { header: "Lúc", key: "at", width: 18 },
    { header: "Đơn", key: "order", width: 14 },
    { header: "Bàn", key: "label", width: 18 },
    { header: "Nội dung", key: "what", width: 34 },
    money("Số tiền", "amount"),
    { header: "Lý do", key: "reason", width: 30 },
    { header: byHeader, key: "by", width: 16 },
    { header: "Người duyệt", key: "approvedBy", width: 16 },
    { header: "Ghi chú", key: "flag", width: 14 },
  ]);
  for (const l of lines)
    ws.addRow({
      ...l,
      branch: branchCell(branchName, l),
      at: formatDateTime(l.at),
      by: l.by ?? "",
      approvedBy: l.approvedBy ?? "",
      flag: l.flag ?? "",
    });
}

export async function lossWorkbook(r: LossReport, branchName?: BranchLabel) {
  const wb = new ExcelJS.Workbook();
  groupSheet(wb, "Tổng hủy món", r.cancels);
  lineSheet(wb, "Từng lần hủy món", r.cancels.lines, "Người hủy", branchName);
  lineSheet(wb, "Đơn hủy", r.cancelledOrders, "Người hủy", branchName);
  lineSheet(wb, "Trả lại, cân lại", r.returns.lines, "Người ghi", branchName);
  groupSheet(wb, "Tổng giảm giá", r.discounts);
  lineSheet(wb, "Từng lần giảm giá", r.discounts.lines, "Người giảm", branchName);
  lineSheet(wb, "Sửa giá món", r.prices.lines, "Người sửa", branchName);
  groupSheet(wb, "Tổng hoàn tiền", r.refunds);
  lineSheet(wb, "Phiếu hoàn tiền", r.refunds.lines, "Người lập", branchName);
  return buffer(wb);
}

export async function anomalyWorkbook(r: AnomalyReport, branchName?: BranchLabel) {
  const wb = new ExcelJS.Workbook();
  const ws = sheet(wb, "Sự việc", [
    ...branchColumns(branchName),
    { header: "Lúc", key: "at", width: 18 },
    { header: "Loại", key: "kind", width: 28 },
    { header: "Nên xem ngay", key: "severe", width: 13 },
    { header: "Ở đâu", key: "place", width: 18 },
    { header: "Đơn", key: "order", width: 14 },
    { header: "Chi tiết", key: "detail", width: 70 },
    { header: "Nhân viên", key: "by", width: 16 },
    { header: "Người duyệt", key: "approvedBy", width: 16 },
  ]);
  for (const e of r.events)
    ws.addRow({
      branch: branchCell(branchName, e),
      at: formatDateTime(e.at),
      kind: ANOMALY_TITLE[e.kind],
      severe: e.severe ? "Có" : "",
      place: e.place,
      order: e.order?.code ?? "",
      detail: e.detail,
      by: e.by ?? "",
      approvedBy: e.approvedBy ?? "",
    });
  for (const basis of RATE_BASES) {
    const rates = sheet(wb, basis === "actor" ? "Tỷ lệ theo người làm" : "Tỷ lệ theo phụ trách", [
      { header: RATE_BASIS_LABEL[basis], key: "name", width: 26 },
      ...branchColumns(branchName),
      money("Tiền hàng", "sold", 16),
      { header: "Lần hủy", key: "cancelCount", width: 9 },
      money("Tiền món hủy", "cancelAmount"),
      { header: "Tỷ lệ hủy", key: "cancelRate", width: 11, style: { numFmt: PERCENT } },
      { header: "Lần giảm giá", key: "discountCount", width: 13 },
      money("Tiền giảm giá", "discountAmount"),
      { header: "Tỷ lệ giảm", key: "discountRate", width: 11, style: { numFmt: PERCENT } },
      { header: "Đánh dấu", key: "flag", width: 26 },
    ]);
    for (const x of r.rates[basis])
      rates.addRow({
        ...x,
        branch: branchCell(branchName, x),
        cancelRate: ratio(x.cancelAmount, x.entered),
        discountRate: ratio(x.discountAmount, x.sold),
        flag: [x.cancelHigh && "Hủy món cao", x.discountHigh && "Giảm giá cao"]
          .filter(Boolean)
          .join(", "),
      });
  }
  return buffer(wb);
}
