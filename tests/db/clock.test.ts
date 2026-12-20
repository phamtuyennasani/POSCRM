import { it, expect, vi } from "vitest";
import { generateKeyPairSync, sign } from "node:crypto";
import { createCanvas } from "@napi-rs/canvas";
import { prisma } from "@/lib/db";
import { newId } from "@/lib/id";
import { P } from "@/modules/auth/permissions";
import { createSession } from "@/modules/auth/session";
import { addDays } from "@/modules/reports/shared";
import { businessDay } from "@/lib/business-day";
import { updateStaff, staffCommand, roster } from "@/modules/staff/service";
import { clockMessage, CLOCK_GRACE, CLOCK_STEP } from "@/modules/staff/clock-shared";
import { issueClockQr, beginScan, checkScan } from "@/modules/staff/clock-token";
import { preparePhoto, purgeClockPhotos, openPhoto } from "@/modules/staff/clock-photo";
import { POST } from "@/app/api/clock/route";
import * as devices from "@/app/api/admin/staff/clock/route";
import { GET as viewPhoto } from "@/app/api/admin/staff/clock/[id]/route";
import { ensureSeed, userId, request, params, noParams, resetUser } from "./helpers";

function phone() {
  const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const publicKey = pair.publicKey.export({ type: "spki", format: "der" }).toString("base64");
  return {
    publicKey,
    sign: (pass: string, id?: string, action?: string, photo?: string) => {
      const message = clockMessage(pass, "hoa", id, action, photo);
      return {
        pass,
        username: "hoa",
        pin: "2222",
        publicKey,
        signature: sign("sha256", Buffer.from(message), {
          key: pair.privateKey,
          dsaEncoding: "ieee-p1363",
        }).toString("base64"),
      };
    },
  };
}
function frame(color: string) {
  const canvas = createCanvas(256, 256),
    c = canvas.getContext("2d");
  c.fillStyle = color;
  c.fillRect(0, 0, 256, 256);
  return canvas.toBuffer("image/jpeg", 80).toString("base64");
}

it("mặc định tắt QR và từ chối cả liên kết cũ khi thiếu hoặc sai cấu hình", async ({
  onTestFinished,
}) => {
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  for (const value of [undefined, "false", "0", "yes", ""]) {
    vi.stubEnv("POS_QR_ATTENDANCE_ENABLED", value);
    const res = await POST(request("/api/clock", { body: { op: "scan" } }), noParams);
    expect(res.status).toBe(404);
    expect((await res.json()).error.message).toContain("đang tắt");
  }
});

it("QR đổi theo thời gian, lượt quét không thể đổi khóa, ca, chiều chấm hoặc ảnh", () => {
  const device = phone(),
    t = CLOCK_STEP * 100,
    branchId = newId();
  const { code } = issueClockQr(branchId, t);
  expect(issueClockQr(branchId, t + CLOCK_STEP).code).not.toBe(code);
  expect(() => beginScan(code, device.publicKey, t + CLOCK_STEP)).toThrow("hết hạn");
  expect(() => beginScan(code.replace(branchId, newId()), device.publicKey, t)).toThrow();
  const { pass } = beginScan(code, device.publicKey, t + 100);
  const id = newId(),
    photo = frame("orange");
  const payload = { ...device.sign(pass, id, "IN", photo), id, action: "IN", photo };
  expect(checkScan(payload, t + CLOCK_STEP).branchId).toEqual(branchId);
  expect(() => checkScan(payload, t + 100 + CLOCK_GRACE)).toThrow("hết hạn");
  for (const override of [
    { id: newId() },
    { action: "OUT" },
    { publicKey: phone().publicKey },
    { photo: frame("blue") },
    { username: "khac" },
  ])
    expect(() => checkScan({ ...payload, ...override }, t + 200)).toThrow();
});

it("chỉ máy được duyệt ghi công kèm ảnh, mỗi mã một lượt, ảnh riêng và tự hết hạn", async ({
  onTestFinished,
}) => {
  vi.stubEnv("POS_QR_ATTENDANCE_ENABLED", "true");
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  const branchId = (await ensureSeed()).branch.id;
  await resetUser("hoa");
  const admin = await userId("minh"),
    worker = await userId("hoa");
  const day = addDays(businessDay(new Date(), "00:00"), 40);
  const actor = { branchId, userId: admin, userName: "Quản lý" };
  const setup = async (body: unknown) =>
    (await updateStaff(actor, staffCommand.parse(body), newId(), { [P.SYSTEM]: "ALL" })).id;
  const employeeId = await setup({
    op: "employee",
    name: "Đối chiếu",
    title: "Phục vụ",
    joined: day,
    userId: worker,
  });
  const shiftId = await setup({
    op: "shift",
    name: "Thử máy",
    start: "08:00",
    end: "16:00",
    window: 30,
  });
  const id = await setup({ op: "assign", employeeId, shiftId, day });
  const initial = Date.parse(day + "T08:01:00+07:00");
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(initial);
    const owner = (await createSession({ branchId, userId: admin, hours: 8 })).token;
    const emp = (await createSession({ branchId, userId: worker, hours: 8 })).token;
    const endpoint = "/api/admin/staff/clock";
    const call = (body: unknown, key = newId()) =>
      POST(request("/api/clock", { body, headers: { "idempotency-key": key } }), noParams);
    const list = (token: string) => devices.GET(request(endpoint, { token }), noParams);
    const decide = (token: string, id: string, approve: boolean) =>
      devices.POST(request(endpoint, { token, body: { id, approve } }), noParams);
    const qr = async () =>
      (await (await devices.GET(request(endpoint + "?qr=1", { token: owner }), noParams)).json())
        .code;
    const device = phone();
    const scan = async (key = device.publicKey) =>
      (await (await call({ op: "scan", code: await qr(), publicKey: key })).json()).pass;
    const pass = await scan();
    const lookup = { op: "lookup", ...device.sign(pass) };
    const punch = (ticket: string, action: string, photo: string) => ({
      op: "punch",
      ...device.sign(ticket, id, action, photo),
      id,
      action,
      photo,
    });
    const photo = frame("orange"),
      inbound = punch(pass, "IN", photo);
    expect(
      (await call({ username: "hoa", pin: "2222", source: "PIN", id, action: "IN" })).status,
    ).toBe(400);
    expect(
      (await call({ username: "hoa", pin: "2222", source: "QR", id, action: "IN" })).status,
    ).toBe(400);
    expect((await call(inbound)).status).toBe(403);
    expect((await (await call(lookup)).json()).pending).toBe(true);
    const waiting = (await (await list(owner)).json()).find(
      (d: { name: string }) => d.name === "Đối chiếu",
    );
    expect((await list(emp)).status).toBe(403);
    expect((await decide(emp, waiting.id, true)).status).toBe(403);
    expect((await decide(owner, waiting.id, true)).status).toBe(200);
    expect((await (await call(lookup)).json()).rows[0].action).toBe("IN");
    const another = phone();
    expect(
      (await call({ op: "lookup", ...another.sign(await scan(another.publicKey)) })).status,
    ).toBe(403);
    expect((await call({ ...inbound, photo: undefined })).status).toBe(400);
    expect((await call(punch(pass, "IN", "a".repeat(96)))).status).toBe(400);
    expect(await prisma.timesheet.findUnique({ where: { scheduleId: id } })).toBeNull();
    const key = newId();
    expect((await call(inbound, key)).status).toBe(200);
    expect((await call(inbound, key)).status).toBe(200);
    vi.setSystemTime(initial + 61000);
    const next = await scan();
    expect((await call(punch(pass, "OUT", frame("blue")))).status).toBe(409);
    expect((await call(punch(next, "OUT", photo))).status).toBe(409);
    expect((await call(punch(next, "OUT", frame("blue")))).status).toBe(200);
    const rows = await prisma.clockProof.findMany({
      where: { scheduleId: id },
      orderBy: { capturedAt: "asc" },
    });
    expect(rows.map((r) => r.action)).toEqual(["IN", "OUT"]);
    const r = rows[0],
      jpeg = (await preparePhoto(photo)).jpeg;
    expect(Buffer.from(r.photo!).equals(jpeg)).toBe(false);
    const read = (token: string) =>
      viewPhoto(request(endpoint + "/" + r.id, { token }), params({ id: r.id }));
    expect((await read(emp)).status).toBe(403);
    await expect(openPhoto(newId(), r.id)).rejects.toThrow();
    const image = await read(owner);
    expect(image.headers.get("cache-control")).toContain("no-store");
    expect(Buffer.from(await image.arrayBuffer())).toEqual(jpeg);
    // Tắt giữa ca phải khóa cả mã đã cấp và ảnh cũ, không làm mất công đã ghi.
    vi.stubEnv("POS_QR_ATTENDANCE_ENABLED", "false");
    expect((await call({ op: "lookup", ...device.sign(next) })).status).toBe(404);
    expect((await call(inbound, key)).status).toBe(404);
    expect((await list(owner)).status).toBe(404);
    expect(
      (await devices.GET(request(endpoint + "?qr=1", { token: owner }), noParams)).status,
    ).toBe(404);
    expect((await decide(owner, waiting.id, false)).status).toBe(404);
    expect((await read(owner)).status).toBe(404);
    const hidden = await roster(branchId, day, day);
    expect(hidden.qrAttendanceEnabled).toBe(false);
    expect(hidden.rows.find((row) => row.id === id)).toMatchObject({
      proofs: [],
      sheet: { arrived: 481, departed: 482 },
    });
    vi.stubEnv("POS_QR_ATTENDANCE_ENABLED", "true");
    expect((await read(owner)).status).toBe(200);
    expect((await decide(owner, waiting.id, false)).status).toBe(200);
    expect((await call({ op: "lookup", ...device.sign(next) })).status).toBe(403);
    await setup({ op: "mark", ids: [id], status: "WORK", arrived: "08:03", departed: "16:00" });
    const report = await roster(branchId, day, day);
    expect(report.rows.find((row) => row.id === id)?.proofs).toHaveLength(2);
    expect(JSON.stringify(report)).not.toContain(photo);
    vi.stubEnv("POS_QR_ATTENDANCE_ENABLED", "false");
    const future = initial + 31 * 86400000;
    vi.setSystemTime(future);
    await purgeClockPhotos();
    expect((await prisma.clockProof.findUnique({ where: { id: r.id } }))?.photo).toBeNull();
    await expect(openPhoto(branchId, r.id)).rejects.toThrow();
    expect(await prisma.timesheet.findUnique({ where: { scheduleId: id } })).toMatchObject({
      arrived: 483,
      departed: 960,
      source: "MANUAL",
    });
  } finally {
    vi.useRealTimers();
  }
});
