import { paperDots, type PrintBlock } from "./document";

type Columns = Extract<PrintBlock, { type: "cols" }>;
type Measure = (text: string, size: number, bold?: boolean) => number;

export const MARGIN = 10;
export const GUTTER = 12;

// Khi thiếu chỗ cho tên món, giữ thành tiền ở cột phải và chuyển phép tính xuống dưới.
function stackItem(row: Columns): PrintBlock[] {
  const [name, qty] = row.cols;
  const price = row.cols.length === 4 ? row.cols[2] : null;
  const amount = row.cols.at(-1)!;
  const detail = price ? `${qty.text} × ${price.text}` : qty.text;
  if (row.header) {
    return [
      {
        type: "row",
        left: `${name.text} · ${detail}`,
        right: amount.text,
        size: row.size,
        bold: true,
      },
    ];
  }
  return [
    { type: "text", text: name.text, size: row.size, bold: true },
    {
      type: "row",
      left: price ? `   ${detail}` : `   SL: ${detail}`,
      right: amount.text,
      size: row.size,
    },
  ];
}

/** Đo cả bảng một lần để mọi dòng có cùng mốc cột, kể cả khi đổi máy in dự phòng. */
export function fitPaper(blocks: PrintBlock[], width: number, measure: Measure): PrintBlock[] {
  const narrow = width === paperDots(58);
  const inner = width - 2 * MARGIN;
  const scaled = blocks.map((b) => {
    if (!narrow || (b.type !== "text" && b.type !== "row" && b.type !== "cols")) return b;
    const size = b.size ?? (b.type === "cols" ? 22 : 24);
    return { ...b, size: Math.max(16, Math.round(size * 0.92)) };
  });
  const layouts = new Map<Columns["table"], number[]>();
  for (const b of scaled) {
    if (b.type !== "cols" || !b.table) continue;
    const widths = layouts.get(b.table) ?? b.cols.map(() => 0);
    b.cols.forEach((c, i) => {
      widths[i] = Math.max(widths[i], Math.ceil(measure(c.text, b.size ?? 22, b.bold)) + 2);
    });
    layouts.set(b.table, widths);
  }

  return scaled.flatMap((b): PrintBlock[] => {
    if (b.type !== "cols" || !b.table) return [b];
    const widths = layouts.get(b.table)!.slice();
    const available = inner - (widths.length - 1) * GUTTER;
    let size = b.size ?? 22;
    if (b.table === "items") {
      widths[0] = available - widths.slice(1).reduce((sum, w) => sum + w, 0);
      if ((narrow && widths.length === 4) || widths[0] < inner * 0.36) return stackItem(b);
    } else if (b.table === "kitchen") {
      widths[0] = Math.max(widths[0], 38);
      widths[1] = available - widths[0];
    } else {
      // Chừa đủ chỗ cho từng cột thuế. Thu nhỏ đồng đều nếu số tiền có nhiều chữ số.
      const spare = available - widths.reduce((sum, w) => sum + w, 0);
      if (spare < 0) size = Math.floor((size * available) / (available - spare));
      else
        widths.forEach((_, i) => {
          widths[i] += (spare * b.cols[i].width) / 100;
        });
    }
    return [{ ...b, size, cols: b.cols.map((col, i) => ({ ...col, width: widths[i] })) }];
  });
}
