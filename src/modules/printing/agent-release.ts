import "server-only";
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { notFound } from "@/lib/errors";

// Bản cài Trạm in đặt sẵn trên máy chủ (8B.10, 8B.12): `pnpm tram-in:dong-goi` tạo bản Windows,
// `pnpm tram-in:dong-goi-mac` tạo bản Mac, mỗi bản kèm một tệp thông tin.
// Chữ ký do máy đóng gói ký, máy chủ chỉ chuyển nguyên; trạm tự kiểm tra trước khi cập nhật.

/** Trạm bản cũ không báo hệ điều hành: đó là bản Windows. */
export const platformSchema = z.enum(["windows", "mac"]).catch("windows");
export type AgentPlatform = z.infer<typeof platformSchema>;

const FILES: Record<AgentPlatform, { installer: string; info: string }> = {
  windows: { installer: "TramIn.exe", info: "ban.json" },
  mac: { installer: "TramIn-Mac.zip", info: "ban-mac.json" },
};

const schema = z.object({
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  size: z.number().int().positive(),
  signature: z.string().max(200),
});
export type AgentRelease = z.infer<typeof schema>;

function file(name: string) {
  const folder =
    process.env.TRAM_IN_DIR ||
    path.join(/*turbopackIgnore: true*/ process.cwd(), "apps/tram-in/phat-hanh");
  return path.join(/*turbopackIgnore: true*/ folder, name);
}

const cached = new Map<AgentPlatform, { key: string; release: AgentRelease | null }>();

/** Bản đang có trên máy chủ, hoặc null khi chưa đóng gói hay tệp không khớp thông tin đi kèm. */
export async function currentRelease(platform: AgentPlatform): Promise<AgentRelease | null> {
  const { installer, info } = FILES[platform];
  try {
    const [a, b] = await Promise.all([stat(file(info)), stat(file(installer))]);
    const key = `${file(info)}:${a.mtimeMs}:${b.mtimeMs}:${b.size}`;
    const known = cached.get(platform);
    if (known?.key === key) return known.release;
    const release = schema.parse(JSON.parse(await readFile(file(info), "utf8")));
    const sha = createHash("sha256")
      .update(await readFile(file(installer)))
      .digest("hex");
    const ok = sha === release.sha256 && b.size === release.size;
    if (!ok) console.error(`[trạm in] ${installer} không khớp ${info}, bỏ qua bản này`);
    cached.set(platform, { key, release: ok ? release : null });
    return ok ? release : null;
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

/** Trả bộ cài theo `?may=windows|mac`. */
export async function installerResponse(req: Request) {
  const platform = platformSchema.parse(new URL(req.url).searchParams.get("may"));
  const release = await currentRelease(platform);
  if (!release) throw notFound("Máy chủ chưa có bộ cài Trạm in. Chạy lệnh đóng gói trước.");
  const { installer } = FILES[platform];
  return new Response(new Uint8Array(await readFile(file(installer))), {
    headers: {
      "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename="${installer}"`,
      "content-length": String(release.size),
      "x-content-type-options": "nosniff",
    },
  });
}
