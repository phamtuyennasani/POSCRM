import "server-only";
import path from "node:path";
import { createCanvas, GlobalFonts, loadImage, type SKRSContext2D } from "@napi-rs/canvas";
import QRCode from "qrcode";
import { paperDots, type PaperWidth, type PrintDoc, type PrintBlock, type Align } from "./document";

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

const PAD = 4;

function font(size: number, bold?: boolean) {
  return `${size}px ${bold ? FONT_BOLD : FONT}`;
}

function wrap(ctx: SKRSContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    const words = para.split(/(\s+)/);
    let line = "";
    for (const w of words) {
      const candidate = line + w;
      if (ctx.measureText(candidate).width <= maxWidth || line === "") {
        // Từ quá dài so với dòng: cắt theo ký tự
        if (line === "" && ctx.measureText(candidate).width > maxWidth) {
          let chunk = "";
          for (const ch of w) {
            if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
              lines.push(chunk);
              chunk = ch;
            } else chunk += ch;
          }
          line = chunk;
        } else line = candidate;
      } else {
        lines.push(line.trimEnd());
        line = w.trimStart();
      }
    }
    lines.push(line.trimEnd());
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
      const lines = wrap(ctx, block.text, inner);
      const lh = Math.round(size * 1.3);
      return {
        height: lines.length * lh + (block.invert ? 8 : 0),
        draw: (c, y) => {
          c.font = font(size, block.bold);
          if (block.invert) {
            c.fillStyle = "#000";
            c.fillRect(0, y, width, lines.length * lh + 8);
            c.fillStyle = "#fff";
          }
          lines.forEach((l, i) => {
            c.fillText(
              l,
              xFor(block.align, width, c.measureText(l).width),
              y + (block.invert ? 4 : 0) + i * lh + size,
            );
          });
          c.fillStyle = "#000";
        },
      };
    }
    case "row": {
      const size = block.size ?? 24;
      ctx.font = font(size, block.bold);
      const rightW = ctx.measureText(block.right).width;
      const leftMax = Math.max(40, inner - rightW - 12);
      const lines = wrap(ctx, block.left, leftMax);
      const lh = Math.round(size * 1.3);
      return {
        height: lines.length * lh,
        draw: (c, y) => {
          c.font = font(size, block.bold);
          lines.forEach((l, i) => c.fillText(l, PAD, y + i * lh + size));
          c.fillText(block.right, width - PAD - rightW, y + size);
        },
      };
    }
    case "cols": {
      const size = block.size ?? 22;
      ctx.font = font(size, block.bold);
      const total = block.cols.reduce((s, c) => s + c.width, 0);
      let x = PAD;
      const cells = block.cols.map((col) => {
        const w = (inner * col.width) / total;
        const lines = wrap(ctx, col.text, w - 6);
        const cell = { x, w, lines, align: col.align };
        x += w;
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
                  ? cell.x + cell.w - 6 - tw
                  : cell.align === "center"
                    ? cell.x + (cell.w - tw) / 2
                    : cell.x;
              c.fillText(l, cx, y + i * lh + size);
            });
          }
        },
      };
    }
    case "divider":
      return {
        height: 14,
        draw: (c, y) => {
          c.fillStyle = "#000";
          if (block.style === "solid") c.fillRect(PAD, y + 6, inner, 2);
          else for (let x = PAD; x < width - PAD; x += 12) c.fillRect(x, y + 6, 6, 2);
        },
      };
    case "space":
      return { height: block.height ?? 12, draw: () => {} };
    case "qr": {
      const size = Math.min(block.size ?? 220, inner);
      const qr = QRCode.create(block.data, { errorCorrectionLevel: "M" });
      const n = qr.modules.size;
      const cell = Math.floor(size / (n + 4));
      const real = cell * (n + 4);
      const captionSize = 20;
      // Chú thích dưới mã: xuống dòng theo "\n" và theo khổ giấy để không bị cắt mép
      ctx.font = font(captionSize);
      const captionLines = block.caption
        ? block.caption.split("\n").flatMap((part) => wrap(ctx, part, inner))
        : [];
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
                c.fillRect(x0 + (col + 2) * cell, y + (r + 2) * cell, cell, cell);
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

export async function renderDoc(doc: PrintDoc, paper: PaperWidth = 80): Promise<RenderedReceipt> {
  ensureFonts();
  const width = paperDots(paper);
  const measure = createCanvas(width, 10).getContext("2d");
  const ops: Op[] = [];
  for (const b of doc.blocks) ops.push(await layout(measure, b, width));
  const height = Math.max(40, ops.reduce((s, o) => s + o.height + 4, 0) + 24);
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#000";
  ctx.textBaseline = "alphabetic";
  let y = 8;
  for (const op of ops) {
    await op.draw(ctx, y);
    y += op.height + 4;
  }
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
