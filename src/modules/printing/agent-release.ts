import "server-only";
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { notFound } from "@/lib/errors";

// Bản cài Trạm in đặt sẵn trên máy chủ (8B.10): `pnpm tram-in:dong-goi` tạo TramIn.exe và ban.json.
// Chữ ký do máy đóng gói ký, máy chủ chỉ chuyển nguyên; trạm tự kiểm tra trước khi cập nhật.

const schema = z.object({
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  size: z.number().int().positive(),
  signature: z.string().max(200),
});
export type AgentRelease = z.infer<typeof schema>;

function folder() {
  return (
    process.env.TRAM_IN_DIR ||
    path.join(/*turbopackIgnore: true*/ process.cwd(), "apps/tram-in/phat-hanh")
  );
}
export const installerPath = () => path.join(/*turbopackIgnore: true*/ folder(), "TramIn.exe");

let cached: { key: string; release: AgentRelease | null } | null = null;

/** Bản đang có trên máy chủ, hoặc null khi chưa đóng gói hay tệp không khớp thông tin đi kèm. */
export async function currentRelease(): Promise<AgentRelease | null> {
  try {
    const info = path.join(/*turbopackIgnore: true*/ folder(), "ban.json");
    const [a, b] = await Promise.all([stat(info), stat(installerPath())]);
    const key = `${info}:${a.mtimeMs}:${b.mtimeMs}:${b.size}`;
    if (cached?.key !== key) {
      const release = schema.parse(JSON.parse(await readFile(info, "utf8")));
      const sha = createHash("sha256")
        .update(await readFile(installerPath()))
        .digest("hex");
      const ok = sha === release.sha256 && b.size === release.size;
      if (!ok) console.error("[trạm in] TramIn.exe không khớp ban.json, bỏ qua bản này");
      cached = { key, release: ok ? release : null };
    }
    return cached.release;
  } catch {
    return null;
  }
}

/** So hai số phiên bản dạng 1.2.3. */
export function newer(a: string, b: string) {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d > 0;
  }
  return false;
}

export async function installerResponse() {
  const release = await currentRelease();
  if (!release) throw notFound("Máy chủ chưa có bộ cài Trạm in. Chạy lệnh đóng gói trước.");
  return new Response(new Uint8Array(await readFile(installerPath())), {
    headers: {
      "content-type": "application/octet-stream",
      "content-disposition": 'attachment; filename="TramIn.exe"',
      "content-length": String(release.size),
      "x-content-type-options": "nosniff",
    },
  });
}
