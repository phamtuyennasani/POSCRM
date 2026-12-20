import "server-only";
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { badRequest, notFound } from "@/lib/errors";
import { MAX_JPEG } from "./clock-shared";

// Giới hạn cả kích thước giải nén trước khi đưa ảnh từ điện thoại vào bộ đọc JPEG.
function cameraFrame(buf: Buffer) {
  if (
    buf.length > MAX_JPEG ||
    buf.length < 32 ||
    buf.readUInt16BE(0) !== 0xffd8 ||
    buf.readUInt16BE(buf.length - 2) !== 0xffd9
  )
    return false;
  for (let p = 2; p + 9 < buf.length && buf[p] === 0xff;) {
    const marker = buf[p + 1],
      len = buf.readUInt16BE(p + 2);
    if (len < 2 || p + 2 + len > buf.length) return false;
    if (marker === 0xc0 || marker === 0xc2) {
      const h = buf.readUInt16BE(p + 5),
        w = buf.readUInt16BE(p + 7);
      return Math.min(h, w) >= 180 && Math.max(h, w) <= 960;
    }
    if (marker === 0xda) return false;
    p += len + 2;
  }
  return false;
}

export async function preparePhoto(input: string) {
  const buf = Buffer.from(input, "base64");
  if (!cameraFrame(buf)) throw badRequest("Ảnh không hợp lệ. Hãy chụp lại bằng camera.");
  const image = await loadImage(buf).catch(() => null);
  if (
    !image ||
    Math.min(image.width, image.height) < 180 ||
    Math.max(image.width, image.height) > 960
  )
    throw badRequest("Không đọc được ảnh. Hãy chụp lại.");
  // Vẽ lại để bỏ siêu dữ liệu và không dùng nguyên tệp do máy gửi lên.
  const canvas = createCanvas(image.width, image.height);
  canvas.getContext("2d").drawImage(image, 0, 0);
  const jpeg = canvas.toBuffer("image/jpeg", 82);
  return { jpeg, photoHash: createHash("sha256").update(jpeg).digest("hex") };
}

function photoKey(branchId: string) {
  return Buffer.from(hkdfSync("sha256", env().APP_SECRET, branchId, "poscrm.clock.photo.v1", 32));
}
export function sealPhoto(branchId: string, id: string, jpeg: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", photoKey(branchId), iv);
  cipher.setAAD(Buffer.from(id));
  const body = Buffer.concat([cipher.update(jpeg), cipher.final()]);
  return new Uint8Array(Buffer.concat([iv, cipher.getAuthTag(), body]));
}
export async function openPhoto(branchId: string, id: string) {
  const row = await prisma.clockProof.findFirst({
    where: { branchId, id, expiresAt: { gt: new Date() } },
    select: { photo: true },
  });
  if (!row?.photo) throw notFound("Không có ảnh hoặc ảnh đã hết thời hạn lưu.");
  const data = Buffer.from(row.photo);
  const cipher = createDecipheriv("aes-256-gcm", photoKey(branchId), data.subarray(0, 12));
  cipher.setAAD(Buffer.from(id));
  cipher.setAuthTag(data.subarray(12, 28));
  return new Uint8Array(Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]));
}
export async function purgeClockPhotos(now = new Date()) {
  return prisma.clockProof.updateMany({
    where: { expiresAt: { lte: now }, photoHash: { not: null } },
    data: { photo: null, photoHash: null },
  });
}
