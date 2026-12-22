"use client";

import { toast } from "@/components/ui/toast";
import type { BrowserSlip } from "@/modules/printing/document";
import { errorMessage } from "./api";

// In phiếu bằng hộp thoại in của trình duyệt (KE-HOACH quyết định 114). Phiếu nằm trong một khung ẩn
// riêng nên chỉ in đúng phiếu, không in lẫn màn hình đang mở.

let frame: HTMLIFrameElement | null = null;
let imageUrl = "";

/** Bề rộng in được: giấy 80mm in 72mm, giấy 58mm in 48mm. Lề 0 để phiếu bắt đầu sát đầu giấy. */
const css = (paper: 58 | 80) => `
  @page { margin: 0 }
  html, body { margin: 0; background: #fff }
  img { display: block; width: ${paper === 58 ? 48 : 72}mm; max-width: 100%; margin: 0 auto }
  img + img { break-before: page }
`;

async function print(slip: BrowserSlip) {
  frame?.remove();
  if (imageUrl) URL.revokeObjectURL(imageUrl);
  const el = document.createElement("iframe");
  frame = el;
  el.title = slip.title;
  el.tabIndex = -1;
  el.setAttribute("aria-hidden", "true");
  el.dataset.testid = "khung-in";
  // Khung rộng bằng khổ giấy: có trình duyệt bỏ qua khung không có kích thước.
  el.style.cssText = `position:fixed;left:0;top:0;width:${slip.paper}mm;height:1px;border:0;visibility:hidden`;
  el.srcdoc = "<!doctype html><html lang='vi'><body></body></html>";
  const loaded = new Promise((done) => el.addEventListener("load", done, { once: true }));
  document.body.append(el);
  await loaded;
  const doc = el.contentDocument!;
  doc.title = slip.title;
  const style = doc.createElement("style");
  style.textContent = css(slip.paper);
  doc.head.append(style);
  imageUrl = URL.createObjectURL(new Blob([slip.svg], { type: "image/svg+xml" }));
  // Mỗi liên một trang
  const pages = Array.from({ length: slip.copies }, () => {
    const img = doc.createElement("img");
    img.alt = slip.title;
    img.src = imageUrl;
    doc.body.append(img);
    return img;
  });
  await Promise.all(pages.map((img) => img.decode()));
  // Khung chỉ bị gỡ ở lần in sau: gỡ ngay khi hộp thoại đóng có thể làm mất lệnh in đang gửi.
  el.contentWindow!.print();
}

/**
 * Máy chủ trả phiếu thì mở hộp thoại in; không có phiếu nghĩa là máy in mạng đã nhận lệnh.
 * Trả về true khi đang in bằng trình duyệt để nơi gọi chọn lời báo cho đúng.
 */
export function openSlip(r: { slip?: BrowserSlip | null } | null) {
  if (!r?.slip) return false;
  if (r.slip.note) toast.info(r.slip.note);
  print(r.slip).catch((e) => toast.error("Chưa mở được hộp thoại in", errorMessage(e)));
  return true;
}

/** Báo sau khi bấm in lại: hộp thoại in tự nói lên kết quả nên không cần báo thêm. */
export function printed(
  r: { printer?: string | null; slip?: BrowserSlip | null },
  message: string,
) {
  if (!openSlip(r)) toast.success(message, r.printer ?? undefined);
}
