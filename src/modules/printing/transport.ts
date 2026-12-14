import "server-only";
import net from "node:net";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

// Gửi dữ liệu tới máy in qua mạng (cổng 9100), báo lỗi rõ ràng khi không kết nối được (0.9.1).

export class PrinterError extends Error {}

export function sendToNetworkPrinter(
  host: string,
  port: number,
  data: Uint8Array,
  timeoutMs = 8000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    let settled = false;
    const done = (err?: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) reject(err);
      else resolve();
    };
    socket.setTimeout(timeoutMs);
    socket.on("timeout", () =>
      done(new PrinterError(`Máy in ${host}:${port} không phản hồi sau ${timeoutMs / 1000} giây`)),
    );
    socket.on("error", (e: NodeJS.ErrnoException) => {
      const reason =
        e.code === "ECONNREFUSED"
          ? "từ chối kết nối (máy in tắt hoặc sai cổng)"
          : e.code === "EHOSTUNREACH" || e.code === "ENETUNREACH"
            ? "không tìm thấy trong mạng (kiểm tra dây mạng, địa chỉ IP)"
            : e.code === "ETIMEDOUT"
              ? "không phản hồi"
              : e.message;
      done(new PrinterError(`Máy in ${host}:${port} ${reason}`));
    });
    socket.connect(port, host, () => {
      socket.write(Buffer.from(data), (err) => {
        if (err) return done(new PrinterError(`Gửi dữ liệu tới máy in lỗi: ${err.message}`));
        socket.end(() => done());
      });
    });
  });
}

/** Máy in "ra file" để thử khi chưa có máy in thật: lưu ảnh phiếu vào thư mục. */
export async function writeToFile(dir: string, name: string, png: Buffer): Promise<string> {
  await mkdir(dir, { recursive: true });
  const safe = name.replace(/[^\p{L}\p{N}._-]+/gu, "_").slice(0, 80);
  const file = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, "-")}_${safe}.png`);
  await writeFile(file, png);
  return file;
}
