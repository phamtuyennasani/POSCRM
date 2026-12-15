// Vẽ biểu tượng mở nhanh (1B.7.4) theo logo của phần mềm: nền xanh đậm, hình thoi vàng.
// Chạy lại khi đổi logo: pnpm tsx scripts/make-icons.ts
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createCanvas } from "@napi-rs/canvas";

const BG = "#0c3b2d";
const GOLD = "#d4b06a";

/** size: cạnh ảnh; rounded: bo góc (biểu tượng thường); mark: tỉ lệ hình thoi so với cạnh. */
function draw(size: number, opts: { rounded: boolean; mark: number }) {
  const c = createCanvas(size, size);
  const g = c.getContext("2d");
  g.fillStyle = BG;
  if (opts.rounded) {
    const r = size * 0.22;
    g.beginPath();
    g.roundRect(0, 0, size, size, r);
    g.fill();
  } else {
    g.fillRect(0, 0, size, size);
  }
  const h = (size * opts.mark) / 2;
  const w = h * 0.9; // hình thoi như logo: rộng 18, cao 20 trên khung 24
  const cx = size / 2;
  const cy = size / 2;
  g.fillStyle = GOLD;
  g.beginPath();
  g.moveTo(cx, cy - h);
  g.lineTo(cx + w, cy);
  g.lineTo(cx, cy + h);
  g.lineTo(cx - w, cy);
  g.closePath();
  g.fill();
  return c.toBuffer("image/png");
}

const root = process.cwd();
mkdirSync(path.join(root, "public", "icons"), { recursive: true });
const out: [string, Buffer][] = [
  ["src/app/icon.png", draw(192, { rounded: true, mark: 0.5 })],
  // iPad, iPhone tự bo góc nên để nền kín cả ô
  ["src/app/apple-icon.png", draw(180, { rounded: false, mark: 0.48 })],
  ["public/icons/icon-192.png", draw(192, { rounded: true, mark: 0.5 })],
  ["public/icons/icon-512.png", draw(512, { rounded: true, mark: 0.5 })],
  // Android cắt theo hình của máy nên hình thoi nằm trong vùng an toàn 80% ở giữa
  ["public/icons/icon-maskable-512.png", draw(512, { rounded: false, mark: 0.4 })],
];
for (const [file, png] of out) {
  writeFileSync(path.join(root, file), png);
  console.log(`${file} (${png.length} byte)`);
}
