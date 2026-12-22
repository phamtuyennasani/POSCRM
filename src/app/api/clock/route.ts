import { requireQrAttendance } from "@/modules/staff/clock-config";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { badRequest, forbidden } from "@/lib/errors";
import { businessDay } from "@/lib/business-day";
import { addDays } from "@/modules/reports/shared";
import { checkCredentials } from "@/modules/auth/login";
import { publicApi } from "@/server/api";
import { metaFromRequest } from "@/server/auth";
import { atShop, limit, limitKey } from "@/modules/access/zone";
import { updateStaff } from "@/modules/staff/service";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
import { beginScan, checkScan } from "@/modules/staff/clock-token";
import { preparePhoto } from "@/modules/staff/clock-photo";
import { requestDevice } from "@/modules/staff/clock-devices";
import { MAX_JPEG } from "@/modules/staff/clock-shared";

const publicKey = z.string().min(60).max(200);
const auth = z.object({
  publicKey,
  pass: z.string().min(64).max(200),
  signature: z.string().length(88),
  username: z.string().trim().min(1).max(50),
  pin: z.string().regex(/^\d{4}$/),
});
const schema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("scan"), code: z.string().min(50).max(120), publicKey }),
  auth.extend({ op: z.literal("lookup") }),
  auth.extend({
    op: z.literal("punch"),
    id: z.string().length(26),
    action: z.enum(["IN", "OUT"]),
    photo: z
      .string()
      .min(32)
      .max(Math.ceil(MAX_JPEG / 3) * 4),
  }),
]);

async function readClock(req: Request) {
  const max = Math.ceil(MAX_JPEG / 3) * 4 + 2048;
  if (!req.headers.get("content-type")?.startsWith("application/json") || !req.body)
    throw badRequest("Yêu cầu chấm công không hợp lệ.");
  const reader = req.body.getReader(),
    parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      throw badRequest("Ảnh quá lớn. Vui lòng chụp lại.");
    }
    parts.push(value);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.concat(parts).toString("utf8"));
  } catch {
    throw badRequest("Dữ liệu chấm công không hợp lệ.");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success)
    throw badRequest("Cần quét QR mới, xác thực thiết bị và chụp ảnh khi chấm công.");
  return parsed.data;
}

export const POST = publicApi(async ({ req }) => {
  requireQrAttendance();
  // Có mặt tại quán được chứng minh bằng mã QR đổi mỗi 30 giây ở quầy, không dựa vào mạng của quán.
  if (!atShop(req)) throw forbidden("Chỉ chấm công trên địa chỉ của quán");
  const { ip } = metaFromRequest(req);
  const key = idempotencyKeyFrom(req);
  if (!key || !limit("clock:" + limitKey(ip), 60)) throw badRequest("Vui lòng thử lại sau");
  const d = await readClock(req);
  if (d.op === "scan") return beginScan(d.code, d.publicKey);
  const scan = checkScan(d);
  const { branchId } = scan;
  const { user, settings } = await checkCredentials(
    { branchId, username: d.username, secret: d.pin },
    { ip, purpose: "login" },
  );
  if (user.loginMethod !== "PIN") throw forbidden("Cần tài khoản nhân viên dùng PIN.");
  const membership = await prisma.userBranchRole.findFirst({
    where: {
      branchId,
      userId: user.id,
      branch: { active: true, deletedAt: null },
      role: { branchId, deletedAt: null },
    },
  });
  if (!membership) throw forbidden("Không còn quyền tại chi nhánh này.");
  const actor = { branchId, userId: user.id, userName: user.displayName, ip };
  const today = businessDay(new Date(), "00:00", settings["day.timezone"]);
  if (d.op === "lookup") {
    const device = await requestDevice(actor, scan.fingerprint);
    if (device.pending) return device;
    const shifts = await prisma.schedule.findMany({
      where: {
        branchId,
        staff: { userId: user.id, leftOn: null },
        day: { gte: addDays(today, -1), lte: addDays(today, 1) },
      },
      include: { shift: true, sheet: true },
      orderBy: [{ day: "asc" }, { shift: { start: "asc" } }],
    });
    return {
      ...device,
      rows: shifts.map((r) => ({
        id: r.id,
        name: r.shift.name,
        day: r.day,
        start: r.shift.start,
        end: r.shift.end,
        action: !r.sheet
          ? "IN"
          : r.sheet.status === "WORK" && r.sheet.departed == null
            ? "OUT"
            : "DONE",
      })),
    };
  }
  const photo = await preparePhoto(d.photo);
  return updateStaff(
    actor,
    { op: "clock", action: d.action, id: d.id, source: "QR" },
    key,
    {},
    new Date(),
    { ...scan, ...photo },
  );
});
