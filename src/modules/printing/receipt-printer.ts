import "server-only";
import { prisma } from "@/lib/db";
import { notFound, ruleViolation } from "@/lib/errors";
import { kickWorker } from "@/modules/queue/queue";
import { getSettings } from "@/modules/settings/settings";
import type { PaperWidth, PrintDoc, PrintOutcome } from "./document";
import { queuePrint } from "./print-service";
import { reachable } from "./reach";
import { renderSvg } from "./render";

// Nơi ra giấy của quầy thu ngân: hóa đơn, tạm tính, phiếu thu chi, phiếu hoàn, phiếu bàn giao ca,
// báo cáo khổ cuộn. Quán chọn một trong hai cách (KE-HOACH quyết định 114):
// - "browser": trả phiếu về cho trang đang mở, trang hiện hộp thoại in. Không cần máy chủ thấy máy in.
// - "printer": gửi tới máy in của quán qua hàng đợi (máy chủ gửi thẳng hoặc qua trạm in), kèm lệnh mở két.
//   Trạm in mất kết nối thì phiếu tự chuyển sang hộp thoại của trình duyệt (quyết định 125).

/** Máy in đầu tiên có chọn "in hóa đơn", ưu tiên máy đang dùng được. */
export async function receiptPrinter(branchId: string) {
  const printers = (
    await prisma.printer.findMany({
      where: { branchId, active: true, deletedAt: null },
      include: { agent: true },
      orderBy: { createdAt: "asc" },
    })
  ).filter((p) => Array.isArray(p.purposes) && (p.purposes as string[]).includes("receipt"));
  return printers.find((p) => reachable(p)) ?? printers[0] ?? null;
}

export const NO_RECEIPT_PRINTER =
  "Chưa có máy in hóa đơn. Vào Quản lý → Máy in, chọn một máy dùng để in hóa đơn.";

export const NO_BROWSER_DRAWER =
  "Quán đang in bằng hộp thoại của trình duyệt nên phần mềm không mở được két. Mở két bằng chìa khóa.";

export type CounterOutput =
  | { via: "browser"; paper: PaperWidth; note?: string }
  | { via: "printer"; printer: { id: string; name: string } };

/** Kiểm tra trước khi ghi sổ: chưa có nơi in thì báo ngay, không đếm lần in. */
export async function counterOutput(branchId: string): Promise<CounterOutput> {
  const s = await getSettings(branchId);
  if (s["receipt.printVia"] === "browser")
    return { via: "browser", paper: s["receipt.browserPaper"] };
  const printer = await receiptPrinter(branchId);
  if (!printer) throw notFound(NO_RECEIPT_PRINTER);
  if (!reachable(printer))
    return {
      via: "browser",
      paper: printer.paperWidth === 58 ? 58 : 80,
      note: `Trạm in của ${printer.name} đang mất kết nối nên phiếu in bằng trình duyệt.`,
    };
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
    return {
      printer: null,
      slip: { ...(await browserSlip(input.doc, out.paper, input.copies)), note: out.note },
    };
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
    if (opts.manual)
      throw ruleViolation(
        out.note ? "Trạm in đang mất kết nối. Mở két bằng chìa khóa." : NO_BROWSER_DRAWER,
      );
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
