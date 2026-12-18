import "server-only";
import { listChannels } from "@/modules/price-lists/channels";
import { listPriceLists, priceTable } from "@/modules/price-lists/price-lists";
import { scopeText } from "@/modules/price-lists/shared";
import ExcelJS from "exceljs";
import type { Writable } from "node:stream";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { badRequest } from "@/lib/errors";
import { businessDayRange, tzOffsetMinutes } from "@/lib/business-day";
import { formatDateTime, formatDayKey } from "@/lib/format";
import { toMilli, milliToNumber } from "@/lib/quantity";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { actionLabel } from "@/modules/audit/labels";
import { PERMISSIONS, SCOPE_LABEL, type Scope } from "@/modules/auth/permissions";
import { loginHoursText } from "@/modules/auth/hours";
import { MENU_COLUMNS, menuRows } from "@/modules/menu/excel";
import { TAX_RATE_LABELS, type TaxRateCodeValue } from "@/modules/menu/labels";
import { taxRateLabel } from "@/modules/orders/pricing";
import {
  dayKeySchema,
  EINVOICE_STATUS_LABEL,
  INVOICE_STATUS_LABEL,
  METHOD_KIND_LABEL,
  ORDER_TYPE_LABEL,
} from "@/modules/reports/shared";
import { orderLabel } from "@/modules/reports/sales";
import { CASH_KIND_LABEL } from "@/modules/shifts/shared";
import { SETTINGS, type SettingKey } from "@/modules/settings/registry";
import { getSettings } from "@/modules/settings/settings";
import { TABLE_HEADERS, tableRows } from "@/modules/tables/tables";

// Xuất toàn bộ dữ liệu ra Excel (1B.6.3, KE-HOACH 5.9). Ghi thẳng ra luồng tải về, đọc cơ sở
// dữ liệu theo từng lô để không giữ cả file trong bộ nhớ. Không xuất mã PIN, mật khẩu, phiên.

export const exportRangeSchema = z
  .object({ from: dayKeySchema.optional(), to: dayKeySchema.optional() })
  .refine((r) => !r.from === !r.to, "Chọn đủ từ ngày và đến ngày, hoặc xuất toàn bộ")
  .refine((r) => !r.from || !r.to || r.from <= r.to, "Từ ngày phải trước đến ngày");

export type ExportRange = z.infer<typeof exportRangeSchema>;

const BATCH = 2000;
/** Excel giới hạn 1.048.576 dòng một trang; quá số này thì sang trang tiếp theo. */
const MAX_ROWS = 1_000_000;

const MONEY = "#,##0";
const QTY = "#,##0.###";
const DATETIME = "dd/mm/yyyy hh:mm";
const DATE = "dd/mm/yyyy";

type Fmt = "money" | "qty" | "datetime" | "date";
const FMT: Record<Fmt, string> = { money: MONEY, qty: QTY, datetime: DATETIME, date: DATE };

interface Col<T> {
  header: string;
  width?: number;
  fmt?: Fmt;
  get: (r: T) => unknown;
}

const yesNo = (v: boolean) => (v ? "Có" : "Không");

const ORDER_STATUS: Record<string, string> = { OPEN: "Đang mở", ...INVOICE_STATUS_LABEL };
const PAYMENT_STATUS: Record<string, string> = {
  UNPAID: "Chưa trả",
  PARTIAL: "Trả một phần",
  PAID: "Đã trả đủ",
};
const ITEM_STATUS: Record<string, string> = {
  PENDING_CONFIRM: "Chờ xác nhận",
  DRAFT: "Chưa gửi bếp",
  SENT: "Đã gửi bếp",
  PREPARING: "Đang làm",
  READY: "Đã xong",
  SERVED: "Đã ra món",
  CANCELLED: "Đã hủy",
};
const ITEM_SOURCE: Record<string, string> = {
  CASHIER: "Thu ngân",
  WAITER: "Phục vụ",
  QR: "Khách quét mã QR",
};
const REASON_KIND: Record<string, string> = {
  ITEM: "Hủy món",
  ORDER: "Hủy đơn",
  DISCOUNT: "Giảm giá",
};

function adjustment(type: string, value: number) {
  return type === "PERCENT" ? `${value / 100}%` : `${value.toLocaleString("vi-VN")}đ`;
}

/** Một trang tính ghi theo luồng; quá MAX_ROWS dòng thì mở trang "Tên (2)". */
class SheetWriter<T> {
  private ws: ExcelJS.Worksheet;
  private rows = 0;
  private part = 1;
  count = 0;

  constructor(
    private wb: ExcelJS.stream.xlsx.WorkbookWriter,
    private name: string,
    private cols: Col<T>[],
  ) {
    this.ws = this.open(name);
  }

  private open(name: string) {
    const ws = this.wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = this.cols.map((c) => ({
      width: c.width ?? 14,
      style: c.fmt ? { numFmt: FMT[c.fmt] } : {},
    }));
    const head = ws.addRow(this.cols.map((c) => c.header));
    head.font = { bold: true };
    head.commit();
    this.rows = 0;
    return ws;
  }

  add(r: T) {
    if (this.rows >= MAX_ROWS) {
      this.ws.commit();
      this.part += 1;
      this.ws = this.open(`${this.name} (${this.part})`);
    }
    this.ws.addRow(this.cols.map((c) => c.get(r) ?? null)).commit();
    this.rows += 1;
    this.count += 1;
  }

  close() {
    this.ws.commit();
    return this.count;
  }
}

/** Đọc theo lô, xếp theo mã (mã tạo theo thời gian nên cũng là thứ tự tạo). */
async function eachBatch<T extends { id: string }>(
  load: (page: { take: number; skip?: number; cursor?: { id: string } }) => Promise<T[]>,
  fn: (rows: T[]) => Promise<void> | void,
) {
  let cursor: string | undefined;
  for (;;) {
    const rows = await load({
      take: BATCH,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    });
    if (rows.length) await fn(rows);
    if (rows.length < BATCH) return;
    cursor = rows[rows.length - 1].id;
  }
}

interface Ctx {
  branchId: string;
  tz: string;
  users: Map<string, string>;
  shifts: Map<string, string>;
  range: { start: Date; end: Date } | null;
}

function makeTime(tz: string) {
  // Excel không có múi giờ: dời về giờ Việt Nam rồi ghi như giờ UTC để hiện đúng giờ quán.
  return (d: Date | null | undefined) =>
    d ? new Date(d.getTime() + tzOffsetMinutes(d, tz) * 60_000) : null;
}

const dayDate = (day: string | null | undefined) => (day ? new Date(`${day}T00:00:00Z`) : null);

/** Đơn thuộc khoảng ngày theo cùng quy tắc với danh sách hóa đơn (KE-HOACH 5.8). */
function orderWhere(ctx: Ctx): Prisma.OrderWhereInput {
  if (!ctx.range) return { branchId: ctx.branchId };
  const r = { gte: ctx.range.start, lt: ctx.range.end };
  return {
    branchId: ctx.branchId,
    OR: [
      { status: "COMPLETED", completedAt: r },
      { status: "CANCELLED", cancelledAt: r },
      { status: "MERGED", updatedAt: r },
      { status: "OPEN", openedAt: r },
    ],
  };
}

export interface ExportSummary {
  sheets: { name: string; rows: number }[];
}

/** Ghi file Excel ra `out`. Trả về số dòng của từng trang. */
export async function writeExport(
  out: Writable,
  branchId: string,
  range: ExportRange,
  meta: { by: string; at?: Date } = { by: "" },
): Promise<ExportSummary> {
  const settings = await getSettings(branchId);
  const tz = settings["day.timezone"];
  const cutoff = settings["day.cutoff"];
  const time = makeTime(tz);
  const [branch, users, shiftRows] = await Promise.all([
    prisma.branch.findUniqueOrThrow({ where: { id: branchId } }),
    prisma.user.findMany({ select: { id: true, displayName: true } }),
    prisma.shift.findMany({
      where: { branchId },
      select: { id: true, code: true, dayIndex: true, businessDay: true },
    }),
  ]);
  const ctx: Ctx = {
    branchId,
    tz,
    users: new Map(users.map((u) => [u.id, u.displayName])),
    shifts: new Map(
      shiftRows.map((s) => [
        s.id,
        `Ca ${s.dayIndex} · ${formatDayKey(s.businessDay).slice(0, 5)} (${s.code})`,
      ]),
    ),
    range:
      range.from && range.to
        ? {
            start: businessDayRange(range.from, cutoff, tz).start,
            end: businessDayRange(range.to, cutoff, tz).end,
          }
        : null,
  };
  const who = (id: string | null | undefined) => (id ? (ctx.users.get(id) ?? "") : "");
  const shiftName = (id: string | null | undefined) => (id ? (ctx.shifts.get(id) ?? "") : "");

  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({
    stream: out,
    useStyles: true,
    useSharedStrings: false,
  });
  wb.creator = "PosCRM";
  const summary: ExportSummary = { sheets: [] };
  const done = (name: string, rows: number) => summary.sheets.push({ name, rows });

  // Thông tin chung
  {
    const ws = wb.addWorksheet("Thông tin");
    ws.columns = [{ width: 26 }, { width: 90 }];
    const rows: [string, string][] = [
      ["Quán", branch.name],
      ["Xuất lúc", formatDateTime(meta.at ?? new Date(), tz)],
      ["Người xuất", meta.by],
      [
        "Phạm vi giao dịch",
        range.from && range.to
          ? `Ngày bán hàng ${formatDayKey(range.from)} đến ${formatDayKey(range.to)}`
          : "Toàn bộ",
      ],
      ["Giờ cắt ngày", cutoff],
      ["Đơn vị tiền", "Đồng; giờ theo giờ Việt Nam"],
      [
        "Ghi chú",
        "Danh mục xuất đủ, kể cả mục đã ngừng. Đơn thuộc ngày bán hàng lúc thu đủ tiền; đơn hủy theo lúc hủy; đơn đang mở theo lúc mở. Không có mã PIN, mật khẩu. Trang Thực đơn và Bàn dùng để nhập lại được.",
      ],
    ];
    for (const r of rows) ws.addRow(r).commit();
    ws.getColumn(1).font = { bold: true };
    ws.commit();
  }

  // ---------- Danh mục ----------
  {
    const ws = new SheetWriter<Record<string, unknown>>(
      wb,
      "Thực đơn",
      MENU_COLUMNS.map((c) => ({
        header: c.header,
        width: c.width,
        fmt: c.key === "price" ? ("money" as const) : undefined,
        get: (r) => r[c.key],
      })),
    );
    for (const r of await menuRows(branchId)) ws.add(r);
    done("Thực đơn", ws.close());
  }
  {
    const combos = await prisma.product.findMany({
      where: { branchId, kind: { not: "NORMAL" } },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    });
    const ids = combos.map((c) => c.id);
    const [items, groups, products, cats] = await Promise.all([
      prisma.comboItem.findMany({ where: { comboId: { in: ids } }, orderBy: { sortOrder: "asc" } }),
      prisma.comboGroup.findMany({
        where: { comboId: { in: ids } },
        include: { items: { orderBy: { sortOrder: "asc" } } },
        orderBy: { sortOrder: "asc" },
      }),
      prisma.product.findMany({ where: { branchId }, select: { id: true, name: true } }),
      prisma.category.findMany({ where: { branchId }, select: { id: true, name: true } }),
    ]);
    const pName = new Map(products.map((p) => [p.id, p.name]));
    const cName = new Map(cats.map((c) => [c.id, c.name]));
    const ws = new SheetWriter<(typeof combos)[number]>(wb, "Combo", [
      { header: "Mã", width: 12, get: (c) => c.code },
      { header: "Tên combo", width: 30, get: (c) => c.name },
      { header: "Nhóm", width: 18, get: (c) => cName.get(c.categoryId) ?? "" },
      { header: "Giá bán", width: 12, fmt: "money", get: (c) => c.price },
      {
        header: "Món cố định",
        width: 50,
        get: (c) =>
          items
            .filter((i) => i.comboId === c.id)
            .map((i) => `${milliToNumber(toMilli(i.quantity))} × ${pName.get(i.productId) ?? ""}`)
            .join("; "),
      },
      {
        header: "Nhóm chọn",
        width: 60,
        get: (c) =>
          groups
            .filter((g) => g.comboId === c.id)
            .map(
              (g) =>
                `${g.name} (chọn ${g.minSelect}–${g.maxSelect}): ${g.items
                  .map(
                    (i) =>
                      `${pName.get(i.productId) ?? ""}${i.extraPrice ? ` +${i.extraPrice}` : ""}`,
                  )
                  .join(", ")}`,
            )
            .join("; "),
      },
      { header: "Đang bán", width: 10, get: (c) => yesNo(c.active && !c.deletedAt) },
    ]);
    combos.forEach((c) => ws.add(c));
    done("Combo", ws.close());
  }
  {
    const groups = await prisma.modifierGroup.findMany({
      where: { branchId },
      include: { modifiers: { orderBy: { sortOrder: "asc" } } },
      orderBy: { sortOrder: "asc" },
    });
    type Row = { g: (typeof groups)[number]; m: (typeof groups)[number]["modifiers"][number] };
    const ws = new SheetWriter<Row>(wb, "Topping", [
      { header: "Nhóm topping", width: 24, get: (r) => r.g.name },
      { header: "Chọn ít nhất", width: 12, get: (r) => r.g.minSelect },
      { header: "Chọn nhiều nhất", width: 14, get: (r) => r.g.maxSelect },
      { header: "Topping", width: 26, get: (r) => r.m.name },
      { header: "Giá", width: 12, fmt: "money", get: (r) => r.m.price },
      {
        header: "Đang dùng",
        width: 10,
        get: (r) => yesNo(r.g.active && r.m.active && !r.g.deletedAt && !r.m.deletedAt),
      },
    ]);
    for (const g of groups) for (const m of g.modifiers) ws.add({ g, m });
    done("Topping", ws.close());
  }
  {
    const rows = await prisma.station.findMany({
      where: { branchId },
      orderBy: { sortOrder: "asc" },
    });
    const ws = new SheetWriter<(typeof rows)[number]>(wb, "Khu chế biến", [
      { header: "Khu chế biến", width: 24, get: (s) => s.name },
      { header: "Số liên in", width: 10, get: (s) => s.copies },
      { header: "Mỗi món một phiếu", width: 18, get: (s) => yesNo(s.oneItemPerTicket) },
      { header: "Đang dùng", width: 10, get: (s) => yesNo(s.active && !s.deletedAt) },
    ]);
    rows.forEach((r) => ws.add(r));
    done("Khu chế biến", ws.close());
  }
  {
    const ws = new SheetWriter<(string | number)[]>(
      wb,
      "Bàn",
      TABLE_HEADERS.map((h, i) => ({ header: h, width: [20, 16, 10, 12][i], get: (r) => r[i] })),
    );
    for (const r of await tableRows(branchId)) ws.add(r);
    done("Bàn", ws.close());
  }
  {
    const rows = await prisma.paymentMethod.findMany({
      where: { branchId },
      orderBy: { sortOrder: "asc" },
    });
    const ws = new SheetWriter<(typeof rows)[number]>(wb, "Hình thức thanh toán", [
      {
        header: "Loại",
        width: 16,
        get: (m) => METHOD_KIND_LABEL[m.kind as keyof typeof METHOD_KIND_LABEL] ?? m.kind,
      },
      { header: "Tên", width: 26, get: (m) => m.name },
      {
        header: "Thông tin",
        width: 60,
        get: (m) => {
          const c = (m.config ?? {}) as Record<string, unknown>;
          if (m.kind === "BANK")
            return [c.bankName, c.accountNo, c.accountName].filter(Boolean).join(" · ");
          if (Array.isArray(c.terminals)) return `Máy POS: ${c.terminals.join(", ")}`;
          return "";
        },
      },
      {
        header: "Đang dùng",
        width: 14,
        get: (m) => (m.kind === "APP" ? "Đơn từ app" : yesNo(m.active)),
      },
    ]);
    rows.forEach((r) => ws.add(r));
    done("Hình thức thanh toán", ws.close());
  }
  {
    const rows = await prisma.surcharge.findMany({
      where: { branchId },
      orderBy: { sortOrder: "asc" },
    });
    const ws = new SheetWriter<(typeof rows)[number]>(wb, "Thu khác", [
      { header: "Tên", width: 24, get: (s) => s.name },
      { header: "Mức", width: 12, get: (s) => adjustment(s.type, s.value) },
      {
        header: "Thuế suất",
        width: 20,
        get: (s) => TAX_RATE_LABELS[s.taxRate as TaxRateCodeValue] ?? s.taxRate,
      },
      { header: "Tự áp", width: 8, get: (s) => yesNo(s.autoApply) },
      {
        header: "Loại đơn",
        width: 24,
        get: (s) =>
          (Array.isArray(s.orderTypes) ? (s.orderTypes as string[]) : [])
            .map((t) => ORDER_TYPE_LABEL[t] ?? t)
            .join(", "),
      },
      { header: "Đang dùng", width: 10, get: (s) => yesNo(s.active && !s.deletedAt) },
    ]);
    rows.forEach((r) => ws.add(r));
    done("Thu khác", ws.close());
  }
  {
    const rows = await listChannels(branchId);
    const ws = new SheetWriter<(typeof rows)[number]>(wb, "Kênh bán", [
      { header: "Tên", width: 24, get: (c) => c.name },
      { header: "Chiết khấu", width: 12, get: (c) => `${c.commissionBp / 100}%` },
      { header: "Phí mỗi đơn", width: 12, fmt: "money", get: (c) => c.feePerOrder },
      { header: "Đang dùng", width: 10, get: (c) => yesNo(c.active) },
    ]);
    rows.forEach((r) => ws.add(r));
    done("Kênh bán", ws.close());
  }
  {
    // Mỗi dòng một giá riêng; bảng giá chưa có giá riêng nào vẫn có một dòng ghi phạm vi
    const [page, lists] = await Promise.all([priceTable(branchId), listPriceLists(branchId)]);
    const [areas, channels] = await Promise.all([
      prisma.area.findMany({ where: { branchId } }),
      listChannels(branchId),
    ]);
    const n = {
      area: (x: string) => areas.find((a) => a.id === x)?.name ?? "",
      channel: (x: string) => channels.find((c) => c.id === x)?.name ?? "",
    };
    type Row = { l: (typeof lists)[number]; r: (typeof page)[number] | null };
    const ws = new SheetWriter<Row>(wb, "Bảng giá", [
      { header: "Bảng giá", width: 22, get: (x) => x.l.name },
      { header: "Phạm vi", width: 46, get: (x) => scopeText(x.l, n) },
      { header: "Đang dùng", width: 10, get: (x) => yesNo(x.l.active) },
      { header: "Mã món", width: 12, get: (x) => x.r?.code ?? "" },
      { header: "Món", width: 30, get: (x) => x.r?.name ?? "" },
      { header: "Giá niêm yết", width: 12, fmt: "money", get: (x) => x.r?.listed ?? null },
      { header: "Giá riêng", width: 12, fmt: "money", get: (x) => x.r?.prices[x.l.id] ?? null },
    ]);
    for (const l of lists) {
      const own = page.filter((r) => r.prices[l.id] !== undefined);
      for (const r of own.length ? own : [null]) ws.add({ l, r });
    }
    done("Bảng giá", ws.close());
  }
  {
    const rows = await prisma.cancelReason.findMany({
      where: { branchId },
      orderBy: [{ kind: "asc" }, { sortOrder: "asc" }],
    });
    const ws = new SheetWriter<(typeof rows)[number]>(wb, "Lý do", [
      { header: "Dùng cho", width: 14, get: (r) => REASON_KIND[r.kind] ?? r.kind },
      { header: "Lý do", width: 40, get: (r) => r.text },
      { header: "Đang dùng", width: 10, get: (r) => yesNo(r.active) },
    ]);
    rows.forEach((r) => ws.add(r));
    done("Lý do", ws.close());
  }
  {
    const ws = new SheetWriter<Prisma.CustomerGetPayload<{ include: { _count: true } }>>(
      wb,
      "Khách hàng",
      [
        { header: "Tên", width: 26, get: (c) => c.name },
        { header: "Số điện thoại", width: 14, get: (c) => c.phone },
        { header: "Ghi chú", width: 30, get: (c) => c.note },
        { header: "Số đơn", width: 8, get: (c) => c._count.orders },
        { header: "Tạo lúc", width: 17, fmt: "datetime", get: (c) => time(c.createdAt) },
        { header: "Đã xóa", width: 8, get: (c) => (c.deletedAt ? "Có" : "") },
      ],
    );
    await eachBatch(
      (page) =>
        prisma.customer.findMany({
          where: { branchId },
          include: { _count: true },
          orderBy: { id: "asc" },
          ...page,
        }),
      (rows) => rows.forEach((r) => ws.add(r)),
    );
    done("Khách hàng", ws.close());
  }
  {
    const rows = await prisma.user.findMany({
      where: { branchRoles: { some: { branchId } } },
      include: { branchRoles: { where: { branchId }, include: { role: true } } },
      orderBy: { createdAt: "asc" },
    });
    // Không lấy mã PIN, mật khẩu: chỉ đọc các cột dưới đây.
    const ws = new SheetWriter<(typeof rows)[number]>(wb, "Người dùng", [
      { header: "Tên", width: 20, get: (u) => u.displayName },
      { header: "Tên đăng nhập", width: 16, get: (u) => u.username },
      { header: "Vai trò", width: 16, get: (u) => u.branchRoles[0]?.role.name ?? "" },
      {
        header: "Đăng nhập bằng",
        width: 14,
        get: (u) => (u.loginMethod === "PIN" ? "Mã PIN" : "Mật khẩu"),
      },
      { header: "Giờ được vào", width: 14, get: (u) => loginHoursText(u) },
      { header: "Chỉ xem của mình", width: 16, get: (u) => yesNo(u.ownDataOnly) },
      {
        header: "Trạng thái",
        width: 12,
        get: (u) => (u.deletedAt ? "Đã xóa" : u.active ? "Đang dùng" : "Đã ngừng"),
      },
      { header: "Đăng nhập lần cuối", width: 17, fmt: "datetime", get: (u) => time(u.lastLoginAt) },
      { header: "Tạo lúc", width: 17, fmt: "datetime", get: (u) => time(u.createdAt) },
    ]);
    rows.forEach((r) => ws.add(r));
    done("Người dùng", ws.close());
  }
  {
    const roles = await prisma.role.findMany({
      where: { branchId, deletedAt: null },
      include: { permissions: true },
      orderBy: { createdAt: "asc" },
    });
    type Row = { role: string; label: string; scope: string };
    const ws = new SheetWriter<Row>(wb, "Vai trò, quyền", [
      { header: "Vai trò", width: 18, get: (r) => r.role },
      { header: "Quyền", width: 40, get: (r) => r.label },
      { header: "Mức", width: 20, get: (r) => r.scope },
    ]);
    for (const role of roles) {
      const granted = new Map(role.permissions.map((p) => [p.permission, p.scope as Scope]));
      if (!granted.size) ws.add({ role: role.name, label: "Chưa có quyền nào", scope: "" });
      for (const def of PERMISSIONS) {
        const scope = granted.get(def.code);
        if (scope)
          ws.add({
            role: role.name,
            label: def.label,
            scope: scope === "ALL" ? "Được làm" : SCOPE_LABEL[scope],
          });
      }
    }
    done("Vai trò, quyền", ws.close());
  }
  {
    const ws = new SheetWriter<[string, unknown]>(wb, "Cài đặt", [
      { header: "Cài đặt", width: 44, get: (r) => SETTINGS[r[0] as SettingKey]?.label ?? r[0] },
      { header: "Mã", width: 28, get: (r) => r[0] },
      {
        header: "Giá trị",
        width: 60,
        get: (r) => (typeof r[1] === "object" ? JSON.stringify(r[1]) : String(r[1])),
      },
    ]);
    for (const e of Object.entries(settings)) ws.add(e);
    done("Cài đặt", ws.close());
  }

  // ---------- Giao dịch ----------
  const ow = orderWhere(ctx);
  const listNames = new Map(
    (
      await prisma.priceList.findMany({ where: { branchId }, select: { id: true, name: true } })
    ).map((l) => [l.id, l.name]),
  );
  {
    const ws = new SheetWriter<
      Prisma.OrderGetPayload<{
        include: {
          tables: { include: { table: { select: { name: true } } } };
          discount: true;
          customer: { select: { name: true; phone: true } };
        };
      }>
    >(wb, "Đơn hàng", [
      { header: "Mã đơn", width: 12, get: (o) => o.code },
      { header: "Trạng thái", width: 11, get: (o) => ORDER_STATUS[o.status] ?? o.status },
      { header: "Thanh toán", width: 13, get: (o) => PAYMENT_STATUS[o.paymentStatus] },
      { header: "Loại đơn", width: 11, get: (o) => ORDER_TYPE_LABEL[o.type] ?? o.type },
      { header: "Bàn", width: 16, get: (o) => orderLabel(o) },
      { header: "App", width: 14, get: (o) => o.channelName },
      { header: "Mã đơn app", width: 16, get: (o) => o.appOrderCode },
      { header: "Số khách", width: 9, get: (o) => o.guestCount },
      { header: "Ngày mở bàn", width: 12, fmt: "date", get: (o) => dayDate(o.businessDay) },
      { header: "Mở lúc", width: 17, fmt: "datetime", get: (o) => time(o.openedAt) },
      { header: "Thu đủ lúc", width: 17, fmt: "datetime", get: (o) => time(o.completedAt) },
      { header: "Ca", width: 26, get: (o) => shiftName(o.shiftId) },
      { header: "Người mở", width: 14, get: (o) => who(o.createdBy) },
      { header: "Nhân viên phụ trách", width: 18, get: (o) => who(o.staffId) },
      { header: "Khách", width: 20, get: (o) => o.customer?.name },
      { header: "SĐT khách", width: 13, get: (o) => o.customer?.phone },
      { header: "Tiền hàng", width: 12, fmt: "money", get: (o) => o.itemsTotal },
      { header: "Giảm giá cả đơn", width: 14, fmt: "money", get: (o) => o.orderDiscount },
      { header: "Lý do giảm", width: 20, get: (o) => o.discount?.reason },
      { header: "Thu khác", width: 11, fmt: "money", get: (o) => o.surchargeTotal },
      { header: "Thuế cộng thêm", width: 13, fmt: "money", get: (o) => o.taxAdded },
      { header: "Làm tròn", width: 10, fmt: "money", get: (o) => o.rounding },
      { header: "Tổng", width: 12, fmt: "money", get: (o) => o.total },
      { header: "Trong đó thuế GTGT", width: 16, fmt: "money", get: (o) => o.taxTotal },
      { header: "Đã thu", width: 12, fmt: "money", get: (o) => o.paidTotal },
      { header: "In tạm tính", width: 11, get: (o) => o.provisionalCount },
      { header: "Hủy lúc", width: 17, fmt: "datetime", get: (o) => time(o.cancelledAt) },
      { header: "Người hủy", width: 14, get: (o) => who(o.cancelledBy) },
      { header: "Lý do hủy", width: 24, get: (o) => o.cancelReason },
      { header: "Ghi chú", width: 24, get: (o) => o.note },
    ]);
    await eachBatch(
      (page) =>
        prisma.order.findMany({
          where: ow,
          include: {
            tables: { include: { table: { select: { name: true } } } },
            discount: true,
            customer: { select: { name: true, phone: true } },
          },
          orderBy: { id: "asc" },
          ...page,
        }),
      (rows) => rows.forEach((r) => ws.add(r)),
    );
    done("Đơn hàng", ws.close());
  }
  {
    const ws = new SheetWriter<
      Prisma.OrderItemGetPayload<{
        include: { order: { select: { code: true } }; modifiers: true };
      }>
    >(wb, "Món trong đơn", [
      { header: "Mã đơn", width: 12, get: (i) => i.order.code },
      { header: "Món", width: 28, get: (i) => (i.parentId ? `  └ ${i.name}` : i.name) },
      { header: "Đơn vị", width: 8, get: (i) => i.unit },
      { header: "Số lượng", width: 9, fmt: "qty", get: (i) => milliToNumber(toMilli(i.quantity)) },
      {
        header: "Trả lại",
        width: 8,
        fmt: "qty",
        get: (i) => milliToNumber(toMilli(i.returnedQty)) || null,
      },
      { header: "Đơn giá", width: 11, fmt: "money", get: (i) => i.unitPrice },
      {
        header: "Topping",
        width: 26,
        get: (i) =>
          i.modifiers.map((m) => `${m.quantity > 1 ? `${m.quantity} × ` : ""}${m.name}`).join(", "),
      },
      { header: "Tiền topping / món", width: 12, fmt: "money", get: (i) => i.modifierTotal },
      { header: "Giảm giá", width: 10, fmt: "money", get: (i) => i.discount },
      { header: "Lý do giảm", width: 18, get: (i) => i.discountReason },
      { header: "Thành tiền", width: 12, fmt: "money", get: (i) => i.amount },
      { header: "Thuế suất", width: 10, get: (i) => taxRateLabel(i.taxRateBp) },
      { header: "Trạng thái", width: 13, get: (i) => ITEM_STATUS[i.status] ?? i.status },
      { header: "Gọi qua", width: 12, get: (i) => ITEM_SOURCE[i.source] ?? i.source },
      { header: "Người gọi", width: 12, get: (i) => who(i.createdBy) },
      { header: "Gọi lúc", width: 17, fmt: "datetime", get: (i) => time(i.createdAt) },
      { header: "Gửi bếp lúc", width: 17, fmt: "datetime", get: (i) => time(i.sentAt) },
      { header: "Hủy lúc", width: 17, fmt: "datetime", get: (i) => time(i.cancelledAt) },
      { header: "Người hủy", width: 12, get: (i) => who(i.cancelledBy) },
      { header: "Người duyệt hủy", width: 14, get: (i) => who(i.cancelApprovedBy) },
      { header: "Lý do hủy", width: 20, get: (i) => i.cancelReason },
      { header: "Giá gốc trước khi sửa", width: 14, fmt: "money", get: (i) => i.originalPrice },
      {
        header: "Bảng giá",
        width: 18,
        get: (i) => (i.priceListId ? (listNames.get(i.priceListId) ?? "") : ""),
      },
      { header: "Giá niêm yết lúc gọi", width: 14, fmt: "money", get: (i) => i.listedPrice },
      { header: "Ghi chú", width: 20, get: (i) => i.note },
    ]);
    await eachBatch(
      (page) =>
        prisma.orderItem.findMany({
          where: { order: ow },
          include: { order: { select: { code: true } }, modifiers: true },
          orderBy: { id: "asc" },
          ...page,
        }),
      (rows) => rows.forEach((r) => ws.add(r)),
    );
    done("Món trong đơn", ws.close());
  }
  {
    const ws = new SheetWriter<
      Prisma.OrderSurchargeGetPayload<{ include: { order: { select: { code: true } } } }>
    >(wb, "Thu khác trong đơn", [
      { header: "Mã đơn", width: 12, get: (s) => s.order.code },
      { header: "Khoản thu", width: 22, get: (s) => s.name },
      { header: "Mức", width: 12, get: (s) => adjustment(s.type, s.value) },
      { header: "Số tiền", width: 12, fmt: "money", get: (s) => s.amount },
      { header: "Thuế suất", width: 10, get: (s) => taxRateLabel(s.taxRateBp) },
      { header: "Tự áp", width: 8, get: (s) => yesNo(s.auto) },
      { header: "Đang tính", width: 10, get: (s) => yesNo(s.active) },
    ]);
    await eachBatch(
      (page) =>
        prisma.orderSurcharge.findMany({
          where: { order: ow },
          include: { order: { select: { code: true } } },
          orderBy: { id: "asc" },
          ...page,
        }),
      (rows) => rows.forEach((r) => ws.add(r)),
    );
    done("Thu khác trong đơn", ws.close());
  }
  {
    const ws = new SheetWriter<
      Prisma.PaymentGetPayload<{ include: { order: { select: { code: true } } } }>
    >(wb, "Thanh toán", [
      { header: "Mã đơn", width: 12, get: (p) => p.order.code },
      {
        header: "Loại",
        width: 14,
        get: (p) => METHOD_KIND_LABEL[p.kind as keyof typeof METHOD_KIND_LABEL] ?? p.kind,
      },
      { header: "Hình thức", width: 20, get: (p) => p.methodName },
      { header: "Số tiền", width: 12, fmt: "money", get: (p) => p.amount },
      { header: "Khách đưa", width: 12, fmt: "money", get: (p) => p.received },
      { header: "Trả lại", width: 11, fmt: "money", get: (p) => p.change },
      { header: "Tham chiếu, mã chuẩn chi", width: 20, get: (p) => p.reference },
      {
        header: "Thẻ",
        width: 14,
        get: (p) => [p.cardType, p.cardLast4 ? `·${p.cardLast4}` : null].filter(Boolean).join(" "),
      },
      { header: "Máy POS", width: 16, get: (p) => p.terminal },
      { header: "Ngày bán hàng", width: 12, fmt: "date", get: (p) => dayDate(p.businessDay) },
      { header: "Thu lúc", width: 17, fmt: "datetime", get: (p) => time(p.createdAt) },
      { header: "Người thu", width: 12, get: (p) => who(p.createdBy) },
      { header: "Ca", width: 26, get: (p) => shiftName(p.shiftId) },
      { header: "Hủy lúc", width: 17, fmt: "datetime", get: (p) => time(p.voidedAt) },
      { header: "Người hủy", width: 12, get: (p) => who(p.voidedBy) },
      { header: "Người duyệt hủy", width: 14, get: (p) => who(p.voidApprovedBy) },
      { header: "Lý do hủy", width: 20, get: (p) => p.voidReason },
    ]);
    await eachBatch(
      (page) =>
        prisma.payment.findMany({
          where: { order: ow },
          include: { order: { select: { code: true } } },
          orderBy: { id: "asc" },
          ...page,
        }),
      (rows) => rows.forEach((r) => ws.add(r)),
    );
    done("Thanh toán", ws.close());
  }
  const dayWhere = range.from && range.to ? { gte: range.from, lte: range.to } : undefined;
  {
    const rows = await prisma.shift.findMany({
      where: { branchId, businessDay: dayWhere },
      orderBy: { openedAt: "asc" },
    });
    const ws = new SheetWriter<(typeof rows)[number]>(wb, "Ca", [
      { header: "Mã ca", width: 11, get: (s) => s.code },
      { header: "Ca", width: 8, get: (s) => `Ca ${s.dayIndex}` },
      { header: "Ngày bán hàng", width: 12, fmt: "date", get: (s) => dayDate(s.businessDay) },
      { header: "Trạng thái", width: 10, get: (s) => (s.status === "OPEN" ? "Đang mở" : "Đã kết") },
      { header: "Người mở", width: 12, get: (s) => who(s.openedBy) },
      { header: "Mở lúc", width: 17, fmt: "datetime", get: (s) => time(s.openedAt) },
      { header: "Tiền đầu ca", width: 12, fmt: "money", get: (s) => s.openingCash },
      { header: "Người kết", width: 12, get: (s) => who(s.closedBy) },
      { header: "Kết lúc", width: 17, fmt: "datetime", get: (s) => time(s.closedAt) },
      { header: "Tiền mặt lý thuyết", width: 15, fmt: "money", get: (s) => s.expectedCash },
      { header: "Tiền đếm được", width: 13, fmt: "money", get: (s) => s.countedCash },
      { header: "Chênh lệch", width: 11, fmt: "money", get: (s) => s.difference },
      { header: "Lý do chênh lệch", width: 26, get: (s) => s.diffReason },
      { header: "Ghi chú mở ca", width: 20, get: (s) => s.openingNote },
    ]);
    rows.forEach((r) => ws.add(r));
    done("Ca", ws.close());
  }
  {
    const ws = new SheetWriter<Prisma.CashTransactionGetPayload<object>>(wb, "Phiếu thu chi", [
      { header: "Mã phiếu", width: 11, get: (v) => v.code },
      { header: "Loại", width: 10, get: (v) => CASH_KIND_LABEL[v.kind] },
      { header: "Khoản", width: 22, get: (v) => v.category },
      {
        header: "Số tiền",
        width: 12,
        fmt: "money",
        get: (v) => (v.kind === "OUT" ? -v.amount : v.amount),
      },
      { header: "Người nộp, nhận", width: 18, get: (v) => v.person },
      { header: "Ghi chú", width: 24, get: (v) => v.note },
      { header: "Ngày bán hàng", width: 12, fmt: "date", get: (v) => dayDate(v.businessDay) },
      { header: "Lập lúc", width: 17, fmt: "datetime", get: (v) => time(v.createdAt) },
      { header: "Người lập", width: 12, get: (v) => who(v.createdBy) },
      { header: "Ca", width: 26, get: (v) => shiftName(v.shiftId) },
      { header: "Hủy lúc", width: 17, fmt: "datetime", get: (v) => time(v.voidedAt) },
      { header: "Người hủy", width: 12, get: (v) => who(v.voidedBy) },
      { header: "Lý do hủy", width: 20, get: (v) => v.voidReason },
    ]);
    await eachBatch(
      (page) =>
        prisma.cashTransaction.findMany({
          where: { branchId, businessDay: dayWhere },
          orderBy: { id: "asc" },
          ...page,
        }),
      (rows) => rows.forEach((r) => ws.add(r)),
    );
    done("Phiếu thu chi", ws.close());
  }
  {
    const ws = new SheetWriter<
      Prisma.RefundGetPayload<{ include: { order: { select: { code: true } }; items: true } }>
    >(wb, "Phiếu hoàn tiền", [
      { header: "Mã phiếu", width: 11, get: (r) => r.code },
      { header: "Mã đơn", width: 12, get: (r) => r.order.code },
      { header: "Số tiền", width: 12, fmt: "money", get: (r) => r.amount },
      { header: "Hình thức", width: 16, get: (r) => r.methodName },
      {
        header: "Món, khoản hoàn",
        width: 40,
        get: (r) =>
          r.items
            .map((i) => (i.kind === "ITEM" ? `${Number(i.quantity)} ${i.name}` : i.name))
            .join(", "),
      },
      { header: "Lý do", width: 26, get: (r) => r.reason },
      { header: "Ngày bán hàng", width: 12, fmt: "date", get: (r) => dayDate(r.businessDay) },
      { header: "Lập lúc", width: 17, fmt: "datetime", get: (r) => time(r.createdAt) },
      { header: "Ca", width: 26, get: (r) => shiftName(r.shiftId) },
      { header: "Người lập", width: 12, get: (r) => who(r.createdBy) },
      { header: "Người duyệt", width: 12, get: (r) => who(r.approvedBy) },
    ]);
    await eachBatch(
      (page) =>
        prisma.refund.findMany({
          where: { branchId, businessDay: dayWhere },
          include: { order: { select: { code: true } }, items: true },
          orderBy: { id: "asc" },
          ...page,
        }),
      (rows) => rows.forEach((r) => ws.add(r)),
    );
    done("Phiếu hoàn tiền", ws.close());
  }
  {
    // Phải nhận từ app (2.7.3): mỗi đơn app một dòng, phiếu hoàn qua app một dòng trừ
    const ws = new SheetWriter<
      Prisma.AppReceivableGetPayload<{
        include: {
          channel: { select: { name: true } };
          order: { select: { code: true; appOrderCode: true } };
          refund: { select: { code: true } };
          receipt: { select: { code: true; receivedDay: true } };
        };
      }>
    >(wb, "Phải nhận từ app", [
      { header: "App", width: 16, get: (r) => r.channel.name },
      { header: "Mã đơn app", width: 16, get: (r) => r.order.appOrderCode },
      { header: "Mã đơn", width: 12, get: (r) => r.order.code },
      { header: "Phiếu hoàn", width: 12, get: (r) => r.refund?.code },
      { header: "Ngày bán hàng", width: 12, fmt: "date", get: (r) => dayDate(r.businessDay) },
      { header: "App đối soát", width: 13, fmt: "money", get: (r) => r.amount },
      { header: "Chiết khấu", width: 12, fmt: "money", get: (r) => r.commission },
      { header: "Phí", width: 10, fmt: "money", get: (r) => r.fee },
      { header: "Phải nhận", width: 12, fmt: "money", get: (r) => r.net },
      { header: "Đã nhận ở", width: 12, get: (r) => r.receipt?.code },
      { header: "Ngày nhận", width: 12, fmt: "date", get: (r) => dayDate(r.receipt?.receivedDay) },
    ]);
    await eachBatch(
      (page) =>
        prisma.appReceivable.findMany({
          where: { branchId, businessDay: dayWhere },
          include: {
            channel: { select: { name: true } },
            order: { select: { code: true, appOrderCode: true } },
            refund: { select: { code: true } },
            receipt: { select: { code: true, receivedDay: true } },
          },
          orderBy: { id: "asc" },
          ...page,
        }),
      (rows) => rows.forEach((r) => ws.add(r)),
    );
    done("Phải nhận từ app", ws.close());
  }
  {
    const rows = await prisma.appReceipt.findMany({
      where: { branchId, receivedDay: dayWhere },
      include: { channel: { select: { name: true } } },
      orderBy: { createdAt: "asc" },
    });
    const ws = new SheetWriter<(typeof rows)[number]>(wb, "Nhận tiền từ app", [
      { header: "Mã", width: 11, get: (r) => r.code },
      { header: "App", width: 16, get: (r) => r.channel.name },
      { header: "Đơn từ ngày", width: 12, fmt: "date", get: (r) => dayDate(r.dayFrom) },
      { header: "Đến ngày", width: 12, fmt: "date", get: (r) => dayDate(r.dayTo) },
      { header: "Số dòng", width: 9, get: (r) => r.lineCount },
      { header: "Phải nhận", width: 12, fmt: "money", get: (r) => r.expected },
      { header: "App chuyển", width: 12, fmt: "money", get: (r) => r.received },
      { header: "Ngày nhận", width: 12, fmt: "date", get: (r) => dayDate(r.receivedDay) },
      { header: "Ghi chú", width: 28, get: (r) => r.note },
      { header: "Người ghi", width: 12, get: (r) => who(r.createdBy) },
      { header: "Hủy lúc", width: 17, fmt: "datetime", get: (r) => time(r.voidedAt) },
      { header: "Người hủy", width: 12, get: (r) => who(r.voidedBy) },
      { header: "Lý do hủy", width: 24, get: (r) => r.voidReason },
    ]);
    rows.forEach((r) => ws.add(r));
    done("Nhận tiền từ app", ws.close());
  }
  {
    const ws = new SheetWriter<
      Prisma.EInvoiceGetPayload<{ include: { order: { select: { code: true; total: true } } } }>
    >(wb, "Hóa đơn điện tử", [
      { header: "Mã đơn", width: 12, get: (e) => e.order.code },
      { header: "Tổng", width: 12, fmt: "money", get: (e) => e.order.total },
      { header: "Trạng thái", width: 14, get: (e) => EINVOICE_STATUS_LABEL[e.status] ?? e.status },
      { header: "Mã số thuế người mua", width: 16, get: (e) => e.buyerTaxCode },
      { header: "Tên công ty", width: 30, get: (e) => e.buyerCompany },
      { header: "Địa chỉ", width: 30, get: (e) => e.buyerAddress },
      { header: "Email", width: 22, get: (e) => e.buyerEmail },
      { header: "Người mua", width: 18, get: (e) => e.buyerName },
      { header: "Mã tra cứu", width: 16, get: (e) => e.lookupCode },
      { header: "Mã cơ quan thuế", width: 18, get: (e) => e.taxAuthorityCode },
      { header: "Phát hành lúc", width: 17, fmt: "datetime", get: (e) => time(e.issuedAt) },
      { header: "Lỗi", width: 30, get: (e) => e.error },
    ]);
    await eachBatch(
      (page) =>
        prisma.eInvoice.findMany({
          where: { order: ow },
          include: { order: { select: { code: true, total: true } } },
          orderBy: { id: "asc" },
          ...page,
        }),
      (rows) => rows.forEach((r) => ws.add(r)),
    );
    done("Hóa đơn điện tử", ws.close());
  }
  {
    const json = (v: unknown) =>
      v === null || v === undefined ? null : typeof v === "string" ? v : JSON.stringify(v);
    const ws = new SheetWriter<Prisma.AuditLogGetPayload<object>>(wb, "Nhật ký thao tác", [
      { header: "Lúc", width: 17, fmt: "datetime", get: (a) => time(a.createdAt) },
      { header: "Người làm", width: 14, get: (a) => a.userName },
      { header: "Thao tác", width: 26, get: (a) => actionLabel(a.action) },
      { header: "Đối tượng", width: 30, get: (a) => a.entityLabel },
      { header: "Trước", width: 30, get: (a) => json(a.before) },
      { header: "Sau", width: 30, get: (a) => json(a.after) },
      { header: "Lý do", width: 24, get: (a) => a.reason },
      { header: "Người duyệt", width: 14, get: (a) => a.approvedByName },
      { header: "Thiết bị", width: 16, get: (a) => a.deviceName },
      { header: "Mã thao tác", width: 18, get: (a) => a.action },
    ]);
    await eachBatch(
      (page) =>
        prisma.auditLog.findMany({
          where: {
            branchId,
            ...(ctx.range ? { createdAt: { gte: ctx.range.start, lt: ctx.range.end } } : {}),
          },
          orderBy: { id: "asc" },
          ...page,
        }),
      (rows) => rows.forEach((r) => ws.add(r)),
    );
    done("Nhật ký thao tác", ws.close());
  }

  await wb.commit();
  return summary;
}

/** Ghi nhật ký trước khi bắt đầu ghi file (để lần xuất bị ngắt giữa chừng vẫn có dấu vết). */
export async function auditExport(actor: AuditActor, range: ExportRange) {
  if (range.from && range.to && range.from > range.to) throw badRequest("Khoảng ngày không hợp lệ");
  await writeAudit(prisma, actor, {
    action: "data.export",
    entityType: "export",
    entityLabel: "Xuất toàn bộ dữ liệu",
    after: {
      pham_vi:
        range.from && range.to
          ? `${formatDayKey(range.from)} đến ${formatDayKey(range.to)}`
          : "Toàn bộ",
    },
    sensitive: true,
  });
}
