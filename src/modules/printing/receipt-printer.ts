import "server-only";
import { prisma } from "@/lib/db";
import { notFound, ruleViolation } from "@/lib/errors";
import { kickWorker } from "@/modules/queue/queue";
import { getSettings } from "@/modules/settings/settings";
import type { PaperWidth, PrintDoc, PrintOutcome } from "./document";
import { queuePrint } from "./print-service";
import { renderSvg } from "./render";

// Nơi ra giấy của quầy thu ngân: hóa đơn, tạm tính, phiếu thu chi, phiếu hoàn, phiếu bàn giao ca,
// báo cáo khổ cuộn. Quán chọn một trong hai cách (KE-HOACH quyết định 114):
// - "browser": trả phiếu về cho trang đang mở, trang hiện hộp thoại in. Không cần máy chủ thấy máy in.
// - "printer": máy chủ gửi thẳng tới máy in mạng qua hàng đợi, kèm lệnh mở két.

/** Máy in đầu tiên đang dùng có chọn "in hóa đơn". */
export async function receiptPrinter(branchId: string) {
  const printers = await prisma.printer.findMany({
    where: { branchId, active: true, deletedAt: null },
    orderBy: { createdAt: "asc" },
  });
  return (
    printers.find(
      (p) => Array.isArray(p.purposes) && (p.purposes as string[]).includes("receipt"),
    ) ?? null
  );
}

export const NO_RECEIPT_PRINTER =
  "Chưa có máy in hóa đơn. Vào Quản lý → Máy in, chọn một máy dùng để in hóa đơn.";

export const NO_BROWSER_DRAWER =
  "Quán đang in bằng hộp thoại của trình duyệt nên phần mềm không mở được két. Mở két bằng chìa khóa.";

export type CounterOutput =
  { via: "browser"; paper: PaperWidth } | { via: "printer"; printer: { id: string; name: string } };

/** Kiểm tra trước khi ghi sổ: chưa có nơi in thì báo ngay, không đếm lần in. */
export async function counterOutput(branchId: string): Promise<CounterOutput> {
  const s = await getSettings(branchId);
  if (s["receipt.printVia"] === "browser")
    return { via: "browser", paper: s["receipt.browserPaper"] };
  const printer = await receiptPrinter(branchId);
  if (!printer) throw notFound(NO_RECEIPT_PRINTER);
  return { via: "printer", printer };
}

export async function printAtCounter(
  out: CounterOutput,
  input: {
    branchId: string;
    doc: PrintDoc;
    copies?: number;
    openDrawer?: boolean;
    dedupeKey: string;
  },
): Promise<PrintOutcome> {
  if (out.via === "browser")
    return { printer: null, slip: await browserSlip(input.doc, out.paper, input.copies) };
  await queuePrint({ ...input, printerId: out.printer.id });
  kickWorker();
  return { printer: out.printer.name, slip: null };
}

export async function browserSlip(doc: PrintDoc, paper: PaperWidth, copies = 1) {
  return { title: doc.title, paper, copies, svg: await renderSvg(doc, paper) };
}

/**
 * Mở két không in (thu tiền mặt khi đơn chưa đủ, mở ca, đếm tiền kết ca).
 * Trình duyệt không gửi được lệnh mở két: việc tự mở thì bỏ qua, người bấm nút thì được báo rõ.
 */
export async function openCashDrawer(
  branchId: string,
  dedupeKey: string,
  opts: { manual?: boolean } = {},
) {
  const out = await counterOutput(branchId);
  if (out.via === "browser") {
    if (opts.manual) throw ruleViolation(NO_BROWSER_DRAWER);
    return;
  }
  await queuePrint({
    branchId,
    printerId: out.printer.id,
    doc: { title: "Mở két tiền", blocks: [] },
    drawerOnly: true,
    dedupeKey,
  });
  kickWorker();
}
