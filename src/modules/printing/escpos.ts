// Lệnh ESC/POS cho máy in nhiệt (0.9.1, 0.9.3).

const ESC = 0x1b;
const GS = 0x1d;

export function initPrinter(): Uint8Array {
  return Uint8Array.from([ESC, 0x40]);
}

/** In ảnh 1 bit bằng lệnh GS v 0, chia thành từng dải để máy in không tràn bộ nhớ đệm. */
export function rasterImage(
  bits: Uint8Array,
  width: number,
  height: number,
  band = 256,
): Uint8Array {
  const rowBytes = width / 8;
  const parts: number[] = [];
  for (let y0 = 0; y0 < height; y0 += band) {
    const h = Math.min(band, height - y0);
    parts.push(
      GS,
      0x76,
      0x30,
      0x00,
      rowBytes & 0xff,
      (rowBytes >> 8) & 0xff,
      h & 0xff,
      (h >> 8) & 0xff,
    );
    const slice = bits.subarray(y0 * rowBytes, (y0 + h) * rowBytes);
    for (const b of slice) parts.push(b);
  }
  return Uint8Array.from(parts);
}

/** Đẩy giấy rồi cắt (cắt một phần để giấy không rơi). */
export function feedAndCut(lines = 4): Uint8Array {
  return Uint8Array.from([ESC, 0x64, lines, GS, 0x56, 0x42, 0x00]);
}

/** Mở két tiền nối với máy in (chân 2). */
export function openDrawer(): Uint8Array {
  return Uint8Array.from([ESC, 0x70, 0x00, 0x19, 0xfa]);
}

export function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}
