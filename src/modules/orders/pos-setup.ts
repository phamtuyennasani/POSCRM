import { qrAttendanceEnabled } from "@/modules/staff/clock-config";
import "server-only";
import { shopOrigin } from "@/modules/access/zone";
import { walletFeatures } from "@/modules/crm/wallet-config";
import { prisma } from "@/lib/db";
import { P } from "@/modules/auth/permissions";
import { approversFor } from "@/server/auth";
import { getSettings } from "@/modules/settings/settings";
import { listCancelReasons } from "./config";
import { listSurcharges } from "./surcharges";
import { resolveTaxRate } from "./pricing";
import { businessDay } from "@/lib/business-day";
import { listPaymentMethods } from "@/modules/payments/methods";
import { transferTarget } from "@/modules/payments/transfer";
import { printerState } from "@/modules/printing/reach";

// Dữ liệu dựng màn thu ngân một lần (1A.5): nhân viên, món tự thêm, lý do hủy, giảm giá, thu khác, cài đặt, máy in.
export async function getPosSetup(branchId: string) {
  const [staff, defaults, reasons, settings, printers, surcharges, methods, transfer] =
    await Promise.all([
      approversFor(branchId, P.ORDER),
      prisma.defaultOrderItem.findMany({
        where: { branchId, active: true },
        orderBy: { createdAt: "asc" },
      }),
      listCancelReasons(branchId, true),
      getSettings(branchId),
      prisma.printer.findMany({
        where: { branchId, deletedAt: null, active: true },
        include: {
          agent: true,
          _count: {
            select: {
              stations: { where: { active: true, deletedAt: null } },
              backupStations: { where: { active: true, deletedAt: null } },
            },
          },
        },
      }),
      listSurcharges(branchId, true),
      listPaymentMethods(branchId, true),
      transferTarget(branchId),
    ]);
  const products = await prisma.product.findMany({
    where: { id: { in: defaults.map((d) => d.productId) }, deletedAt: null, active: true },
    include: { variants: true },
  });
  return {
    qrAttendanceEnabled: qrAttendanceEnabled(),
    // Chạy trên tên miền thì quản lý duyệt máy mới ngay ở Điều hành ca (8A.3)
    deviceApproval: shopOrigin() !== null,
    wallet: walletFeatures(),
    staff: staff.map((s) => ({ id: s.userId, name: s.name, roleName: s.roleName })),
    defaultItems: defaults.flatMap((d) => {
      const p = products.find((x) => x.id === d.productId);
      if (!p) return [];
      const v = d.variantId ? p.variants.find((x) => x.id === d.variantId) : null;
      return [
        {
          id: d.id,
          name: v ? `${p.name} (${v.name})` : p.name,
          price: v ? v.price : p.price,
          quantity: Number(d.quantity),
          perGuest: d.perGuest,
          orderTypes: d.orderTypes as string[],
        },
      ];
    }),
    cancelReasons: reasons.map((r) => ({ id: r.id, kind: r.kind, text: r.text })),
    settings: {
      newItemsFirst: settings["order.newItemsFirst"],
      kitchenPrintEnabled: settings["kitchen.printEnabled"],
      kitchenScreenEnabled: settings["kitchen.screenEnabled"],
      remindMinutes: settings["kitchen.remindMinutes"],
      tableNotice: settings["kitchen.tableNotice"],
      storeName: settings["store.name"],
      // Hạn mức thu ngân tự giảm giá không cần PIN (1B.2.2, 1B.2.3)
      discountLimits: {
        itemPercent: settings["discount.itemPercent"],
        itemAmount: settings["discount.itemAmount"],
        orderPercent: settings["discount.orderPercent"],
        orderAmount: settings["discount.orderAmount"],
      },
      tax: {
        method: settings["tax.method"],
        pricesIncludeTax: settings["tax.pricesIncludeTax"],
        roundingStep: settings["rounding.step"],
        roundingMode: settings["rounding.mode"],
      },
    },
    // Các khoản thu khác thu ngân bật tắt trên đơn (1B.2.4)
    surcharges: surcharges.map((x) => ({
      id: x.id,
      name: x.name,
      type: x.type,
      value: x.value,
      autoApply: x.autoApply,
      // Thuế suất nếu áp hôm nay, để màn hình xem trước tổng tiền; đơn vẫn chụp lại lúc áp
      taxRateBp: resolveTaxRate(
        { taxRate: x.taxRate, alcoholTobacco: false },
        {
          rateBp: settings["tax.defaultRate"],
          rateAfterBp: settings["tax.rateAfter"],
          switchDay: settings["tax.switchDay"],
        },
        businessDay(new Date(), settings["day.cutoff"], settings["day.timezone"]),
      ),
    })),
    printers: printers.map((p) => ({
      id: p.id,
      name: p.name,
      ...printerState(p),
      viaAgent: p.via === "agent",
      receipt: Array.isArray(p.purposes) && (p.purposes as string[]).includes("receipt"),
      kitchen: p._count.stations + p._count.backupStations > 0,
    })),
    // Thu tiền (1B.3): hình thức đang dùng, mặc định khi mở màn thanh toán
    payment: {
      methods: methods.map((m) => ({
        id: m.id,
        kind: m.kind,
        name: m.name,
        // Đang bật cổng báo tiền về thì mã QR dẫn tới tài khoản đã nối với cổng đó (5.6.6)
        bank: m.kind === "BANK" ? (transfer?.bank ?? null) : null,
        terminals: m.terminals,
      })),
      transferPrefix: transfer?.prefix ?? "",
      defaultMethod: settings["payment.defaultMethod"],
      defaultAmount: settings["payment.defaultAmount"],
      openDrawerOnCash: settings["payment.openDrawerOnCash"],
      autoPrint: settings["receipt.autoPrint"],
      printVia: settings["receipt.printVia"],
      autoSendOnPayment: settings["order.autoSendOnPayment"],
    },
  };
}
export type PosSetup = Awaited<ReturnType<typeof getPosSetup>>;
