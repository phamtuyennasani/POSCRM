import "server-only";
import path from "node:path";
import {
  createCanvas,
  GlobalFonts,
  loadImage,
  SvgExportFlag,
  type SKRSContext2D,
} from "@napi-rs/canvas";
import QRCode from "qrcode";
import { paperDots, type PaperWidth, type PrintDoc, type PrintBlock, type Align } from "./document";
import { fitPaper, GUTTER, MARGIN as PAD } from "./paper-layout";

// Dựng phiếu in thành ảnh đen trắng đúng chiều rộng khổ giấy (0.9.2, 0.9.3).

const FONT = "PosReceipt";
const FONT_BOLD = "PosReceiptBold";
let fontsLoaded = false;

function ensureFonts() {
  if (fontsLoaded) return;
  const dir = path.join(process.cwd(), "node_modules/@fontsource/be-vietnam-pro/files");
  // Mỗi độ đậm một tên riêng để chữ thường và chữ đậm khác nhau rõ trên giấy in.
  for (const [weight, family] of [
    [500, FONT],
    [700, FONT_BOLD],
  ] as const) {
    for (const sub of ["latin", "latin-ext", "vietnamese"]) {
      GlobalFonts.registerFromPath(
        path.join(dir, `be-vietnam-pro-${sub}-${weight}-normal.woff2`),
        family,
      );
    }
  }
  fontsLoaded = true;
}

function font(size: number, bold?: boolean) {
  return `${size}px ${bold ? FONT_BOLD : FONT}`;
}

function wrap(ctx: SKRSContext2D, text: string, maxWidth: number, balance = false): string[] {
  const lines: string[] = [];
  const width = (t: string) => ctx.measureText(t).width;
  for (const para of text.normalize("NFC").split(/\r?\n/)) {
    if (width(para) <= maxWidth) {
      lines.push(para);
      continue;
    }
    // Ngắt giữa hai nhóm thông tin, tránh tách số điện thoại khỏi nhãn.
    if (balance && para.includes(" · ")) {
      for (const part of para.split(" · ")) lines.push(...wrap(ctx, part, maxWidth, true));
      continue;
    }
    const words = para.trim().split(/\s+/);
    if (balance && width(para) < 2 * maxWidth && words.length > 1) {
      // Cân hai dòng địa chỉ, tiêu đề hoặc lời chào, tránh một từ lẻ ở cuối.
      let best: string[] | undefined;
      let delta = Infinity;
      for (let i = 1; i < words.length; i++) {
        const parts = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
        const [a, b] = parts.map(width);
        if (a > maxWidth) break;
        if (b <= maxWidth && Math.abs(a - b) < delta) {
          best = parts;
          delta = Math.abs(a - b);
        }
      }
      if (best) {
        lines.push(...best);
        continue;
      }
    }
    let line = "";
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (width(next) <= maxWidth) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      // Mã tra cứu dài có thể đứng sau một nhãn, không nhất thiết ở đầu dòng.
      for (const ch of word) {
        if (line && width(line + ch) > maxWidth) {
          lines.push(line);
          line = "";
        }
        line += ch;
      }
    }
    lines.push(line);
  }
  return lines;
}

function xFor(align: Align | undefined, width: number, textWidth: number) {
  if (align === "center") return Math.max(PAD, (width - textWidth) / 2);
  if (align === "right") return Math.max(PAD, width - PAD - textWidth);
  return PAD;
}

interface Op {
  height: number;
  draw: (ctx: SKRSContext2D, y: number) => Promise<void> | void;
}

async function layout(ctx: SKRSContext2D, block: PrintBlock, width: number): Promise<Op> {
  const inner = width - PAD * 2;
  switch (block.type) {
    case "text": {
      const size = block.size ?? 24;
      ctx.font = font(size, block.bold);
      const inset = block.indent ?? (block.invert && block.align !== "center" ? 8 : 0);
      const lines = wrap(
        ctx,
        block.text,
        inner - inset - (block.invert ? 8 : 0),
        block.align === "center" || !!block.bold,
      );
      const lh = Math.round(size * 1.3);
      const pad = block.ruled ? 7 : block.invert ? 4 : 0;
      return {
        height: lines.length * lh + pad * 2,
        draw: (c, y) => {
          c.font = font(size, block.bold);
          if (block.invert) {
            c.fillStyle = "#000";
            const w =
              block.align === "center"
                ? inner
                : Math.ceil(Math.max(...lines.map((line) => c.measureText(line).width))) + 16;
            c.fillRect(PAD, y, w, lines.length * lh + 2 * pad);
            c.fillStyle = "#fff";
          }
          lines.forEach((l, i) => {
            const x = Math.round(xFor(block.align, width, c.measureText(l).width));
            if (block.ruled && lines.length === 1 && x - PAD > 24) {
              const mid = y + pad + Math.round(lh / 2);
              const len = x - PAD - 12;
              c.fillRect(PAD, mid, len, 2);
              c.fillRect(width - PAD - len, mid, len, 2);
            }
            c.fillText(l, x + inset, y + pad + i * lh + size);
          });
          c.fillStyle = "#000";
        },
      };
    }
    case "row": {
      const size = block.size ?? 24;
      ctx.font = font(size, block.bold);
      const rightW = ctx.measureText(block.right).width;
      const leftMax = inner - rightW - GUTTER;
      let labelSize = block.total ? Math.round(size * 0.74) : size;
      ctx.font = font(labelSize, block.bold);
      if (block.total && ctx.measureText(block.left).width > leftMax) {
        labelSize = Math.max(
          17,
          Math.floor((labelSize * leftMax) / ctx.measureText(block.left).width),
        );
        ctx.font = font(labelSize, block.bold);
      }
      const stacked =
        !!block.left &&
        !!block.right &&
        (leftMax < inner * 0.35 ||
          (leftMax < inner * 0.55 && ctx.measureText(block.left).width > leftMax * 1.5) ||
          (block.total && ctx.measureText(block.left).width > leftMax) ||
          block.left.split(/\s+/).some((w) => ctx.measureText(w).width > leftMax));
      const leftLines = block.left
        ? wrap(ctx, block.left, stacked || !block.right ? inner : leftMax, true)
        : [];
      ctx.font = font(size, block.bold);
      const rightLines = block.right ? wrap(ctx, block.right, inner) : [];
      const lh = Math.round(size * 1.28);
      const leftH = stacked ? Math.round(labelSize * 1.28) : lh;
      const offset = stacked ? leftLines.length * leftH : 0;
      const pad = block.total ? 10 : 0;
      const rowHeight = Math.max(leftLines.length * leftH, offset + rightLines.length * lh);
      const caption = block.caption
        ? await layout(
            ctx,
            {
              type: "text",
              text: block.caption,
              align: "right",
              size: Math.max(17, Math.round(size * 0.63)),
              bold: true,
            },
            width,
          )
        : null;
      const height = rowHeight + (caption?.height ?? 0) + pad * 2;
      return {
        height,
        draw: (c, y) => {
          if (block.total) {
            c.fillRect(PAD, y + 2, inner, 3);
            c.fillRect(PAD, y + height - 4, inner, 2);
          }
          c.font = font(labelSize, block.bold);
          const baseline = stacked ? labelSize : Math.round(size - (size - labelSize) * 0.38);
          leftLines.forEach((l, i) => c.fillText(l, PAD, y + pad + i * leftH + baseline));
          c.font = font(size, block.bold);
          rightLines.forEach((l, i) =>
            c.fillText(
              l,
              Math.round(width - PAD - c.measureText(l).width),
              y + pad + offset + i * lh + size,
            ),
          );
          return caption?.draw(c, y + pad + rowHeight);
        },
      };
    }
    case "cols": {
      const size = block.size ?? 22;
      ctx.font = font(size, block.bold);
      const total = block.cols.reduce((s, c) => s + c.width, 0);
      const available = inner - (block.cols.length - 1) * GUTTER;
      let x = PAD;
      const cells = block.cols.map((col) => {
        const w = (available * col.width) / total;
        const lines = wrap(ctx, col.text, w, !col.align || col.align === "left");
        const cell = { x, w, lines, align: col.align };
        x += w + GUTTER;
        return cell;
      });
      const lh = Math.round(size * 1.3);
      const rows = Math.max(...cells.map((c) => c.lines.length));
      return {
        height: rows * lh,
        draw: (c, y) => {
          c.font = font(size, block.bold);
          for (const cell of cells) {
            cell.lines.forEach((l, i) => {
              const tw = c.measureText(l).width;
              const cx =
                cell.align === "right"
                  ? cell.x + cell.w - tw
                  : cell.align === "center"
                    ? cell.x + (cell.w - tw) / 2
                    : cell.x;
              c.fillText(l, Math.round(cx), y + i * lh + size);
            });
          }
        },
      };
    }
    case "divider":
      return {
        height: 10,
        draw: (c, y) => {
          c.fillStyle = "#000";
          if (block.style === "solid") c.fillRect(PAD, y + 4, inner, 2);
          else for (let x = PAD; x < width - PAD; x += 10) c.fillRect(x, y + 4, 5, 2);
        },
      };
    case "space":
      return { height: block.height ?? 12, draw: () => {} };
    case "qr": {
      const size = Math.min(block.size ?? 220, inner);
      const qr = QRCode.create(block.data, { errorCorrectionLevel: "M" });
      const n = qr.modules.size;
      // Chừa viền trắng 4 ô mỗi phía, mỗi ô chiếm một số nguyên điểm in.
      const cell = Math.max(1, Math.floor(size / (n + 8)));
      const real = cell * (n + 8);
      const captionSize = width === 384 ? 17 : 19;
      // Chú thích dưới mã: xuống dòng theo "\n" và theo khổ giấy để không bị cắt mép
      ctx.font = font(captionSize);
      const captionLines = block.caption ? wrap(ctx, block.caption, inner, true) : [];
      const lh = Math.round(captionSize * 1.3);
      return {
        height: real + (captionLines.length ? captionLines.length * lh + 6 : 0),
        draw: (c, y) => {
          const x0 = Math.floor((width - real) / 2);
          c.fillStyle = "#fff";
          c.fillRect(x0, y, real, real);
          c.fillStyle = "#000";
          for (let r = 0; r < n; r++)
            for (let col = 0; col < n; col++)
              if (qr.modules.get(r, col))
                c.fillRect(x0 + (col + 4) * cell, y + (r + 4) * cell, cell, cell);
          c.font = font(captionSize);
          captionLines.forEach((l, i) => {
            const tw = c.measureText(l).width;
            c.fillText(l, (width - tw) / 2, y + real + i * lh + captionSize + 4);
          });
        },
      };
    }
    case "image": {
      const img = await loadImage(block.dataUrl);
      const w = Math.min(block.width ?? 200, inner);
      const h = Math.round((img.height / img.width) * w);
      return { height: h + 6, draw: (c, y) => void c.drawImage(img, (width - w) / 2, y, w, h) };
    }
  }
}

export interface RenderedReceipt {
  width: number;
  height: number;
  png: Buffer;
  /** Ảnh 1 bit: mỗi hàng `width/8` byte, bit 1 là điểm đen. */
  bits: Uint8Array;
}

async function compose(doc: PrintDoc, paper: PaperWidth) {
  ensureFonts();
  const width = paperDots(paper);
  const measure = createCanvas(width, 10).getContext("2d");
  const ops: Op[] = [];
  const blocks = fitPaper(doc.blocks, width, (text, size, bold) => {
    measure.font = font(size, bold);
    return measure.measureText(text).width;
  });
  for (const b of blocks) ops.push(await layout(measure, b, width));
  const height = Math.max(40, ops.reduce((s, o) => s + o.height + 4, 0) + 24);
  const paint = async (ctx: SKRSContext2D) => {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#000";
    ctx.textBaseline = "alphabetic";
    let y = 8;
    for (const op of ops) {
      await op.draw(ctx, y);
      y += op.height + 4;
    }
  };
  return { width, height, paint };
}

/**
 * Cùng bố cục với máy in nhiệt nhưng là hình vẽ nét để in từ trình duyệt: chữ đã đổi thành nét
 * nên không phụ thuộc phông của máy khách và không nhòe khi trình điều khiển máy in co giãn.
 */
export async function renderSvg(doc: PrintDoc, paper: PaperWidth = 80): Promise<string> {
  const { width, height, paint } = await compose(doc, paper);
  const canvas = createCanvas(width, height, SvgExportFlag.ConvertTextToPaths);
  await paint(canvas.getContext("2d"));
  // Một phần mười điểm in là đủ nét; bớt số lẻ để phiếu nhẹ hơn khi tải qua mạng.
  return canvas
    .getContent()
    .toString("utf8")
    .replace(/>\s+</g, "><")
    .replace(/ d="[^"]+"/g, (d) => d.replace(/-?\d+\.\d+/g, (n) => String(+Number(n).toFixed(1))));
}

export async function renderDoc(doc: PrintDoc, paper: PaperWidth = 80): Promise<RenderedReceipt> {
  const { width, height, paint } = await compose(doc, paper);
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  await paint(ctx);
  const data = ctx.getImageData(0, 0, width, height).data;
  const rowBytes = width / 8;
  const bits = new Uint8Array(rowBytes * height);
  for (let yy = 0; yy < height; yy++) {
    for (let xx = 0; xx < width; xx++) {
      const i = (yy * width + xx) * 4;
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      if (lum < 160) bits[yy * rowBytes + (xx >> 3)] |= 0x80 >> (xx & 7);
    }
  }
  return { width, height, png: canvas.toBuffer("image/png"), bits };
}
