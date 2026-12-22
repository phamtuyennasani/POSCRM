import "server-only";
import type { PaperWidth, PrintDoc } from "./document";
import { concatBytes, feedAndCut, initPrinter, openDrawer, rasterImage } from "./escpos";
import { renderDoc } from "./render";

// Lệnh gửi tới máy in: dùng chung cho máy chủ gửi thẳng và trạm in (8B). Trạm chỉ chuyển lệnh, không
// tự dựng phiếu, nên đổi mẫu in không phải cập nhật máy ở quán.

export interface PrintPayload {
  printerId: string;
  backupPrinterId?: string | null;
  kitchenPrintVersion?: number;
  doc: PrintDoc;
  copies?: number;
  openDrawer?: boolean;
  cut?: boolean;
  drawerOnly?: boolean; // chỉ mở két, không in (thu tiền mặt giữa chừng, 1B.3.13)
}

/** Phiếu có thể đã ra giấy ở máy khác (quyết định 126): báo ngay đầu phiếu để bếp đối chiếu. */
function withNotice(doc: PrintDoc): PrintDoc {
  return {
    ...doc,
    blocks: [
      { type: "text", text: "CÓ THỂ ĐÃ IN", align: "center", size: 34, bold: true, invert: true },
      { type: "text", text: "Đối chiếu trước khi làm", align: "center", size: 22, bold: true },
      { type: "space", height: 8 },
      ...doc.blocks,
    ],
  };
}

export async function printCommands(
  payload: PrintPayload,
  paperWidth: number,
  opts: { openDrawer?: boolean; maybePrinted?: boolean } = {},
) {
  const drawer = opts.openDrawer ?? !!payload.openDrawer;
  if (payload.drawerOnly)
    return { bytes: concatBytes([initPrinter(), openDrawer()]), png: null, height: 0, copies: 1 };
  const rendered = await renderDoc(
    opts.maybePrinted ? withNotice(payload.doc) : payload.doc,
    (paperWidth === 58 ? 58 : 80) as PaperWidth,
  );
  const copies = Math.max(1, Math.min(payload.copies ?? 1, 5));
  const chunks: Uint8Array[] = [initPrinter()];
  if (drawer) chunks.push(openDrawer());
  for (let i = 0; i < copies; i++) {
    chunks.push(rasterImage(rendered.bits, rendered.width, rendered.height));
    if (payload.cut !== false) chunks.push(feedAndCut());
  }
  return { bytes: concatBytes(chunks), png: rendered.png, height: rendered.height, copies };
}
