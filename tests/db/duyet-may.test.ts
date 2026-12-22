import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { proxy } from "@/proxy";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { POST as logoutRoute } from "@/app/api/auth/logout/route";
import { GET as loginInfo } from "@/app/api/auth/users/route";
import { GET as listApi } from "@/app/api/devices/route";
import { POST as decideApi } from "@/app/api/devices/[id]/route";
import { limitKey, zone } from "@/modules/access/zone";
import { guestBase } from "@/modules/guest/catalog";
import { POST as clockApi } from "@/app/api/clock/route";
import { POST as shopApi } from "@/app/api/storefront/route";
import { hashSecret } from "@/modules/auth/password";
import { deviceCode, newDeviceKey, type DeviceList } from "@/modules/auth/devices";
import { findSession } from "@/modules/auth/session";
import { subscribe, type ServerEvent } from "@/modules/realtime/bus";
import { setOwnerPassword } from "../../scripts/vps/chu-quan";
import { ensureSeed, loginAs, noParams, params, request, resetUser, userId } from "./helpers";

// Chặng 8A: phần mềm chạy trên tên miền của quán, máy mới phải được duyệt mới dùng được PIN.
const HOST = "quan.example";
const EDGE = "e".repeat(40);
const STRONG = "Mat-Khau-Rat-Manh-2026";
let turn = 0;

/** Yêu cầu đi qua cổng vào HTTPS, mỗi bài một địa chỉ máy khách để không dính giới hạn của bài khác. */
function online(
  url: string,
  init: {
    key?: string;
    app?: boolean;
    body?: unknown;
    token?: string;
    ip?: string;
    lock?: string;
  } = {},
) {
  const cookies = [
    init.key && !init.app ? `poscrm_may=${init.key}` : "",
    init.token && !init.app ? `poscrm_sid=${init.token}` : "",
    init.lock ? `poscrm_lock=${init.lock}` : "",
  ].filter(Boolean);
  return request(url, {
    body: init.body,
    headers: {
      host: HOST,
      "x-forwarded-for": init.ip ?? `203.0.113.${turn}`,
      ...(cookies.length ? { cookie: cookies.join("; ") } : {}),
      ...(init.app ? { "x-client": "app" } : { origin: "https://" + HOST }),
      ...(init.app && init.key ? { "x-device-key": init.key } : {}),
    },
  });
}
const signIn = (
  username: string,
  secret: string,
  over: { key?: string; app?: boolean; ip?: string } = {},
) => loginRoute(online("/api/auth/login", { body: { username, secret }, ...over }), noParams);
const cookieOf = (res: Response, name: string) =>
  res.headers
    .getSetCookie()
    .find((c) => c.startsWith(name + "="))
    ?.split(";")[0]
    .slice(name.length + 1);

async function devices(token: string) {
  const res = await listApi(request("/api/devices", { token }), noParams);
  return { status: res.status, list: ((await res.json()) as DeviceList).devices };
}
async function decide(token: string, id: string, approve: boolean) {
  return decideApi(request(`/api/devices/${id}`, { token, body: { approve } }), params({ id }));
}
async function approvedKey(username: string, secret: string, app = false) {
  const key = newDeviceKey();
  expect((await signIn(username, secret, { key, app })).status).toBe(403);
  const manager = await loginAs("hoa", "2222");
  const row = (await devices(manager)).list.find((d) => d.code === deviceCode(key));
  expect((await decide(manager, row!.id, true)).status).toBe(200);
  return { key, id: row!.id };
}

let branchId = "";
beforeAll(async () => {
  branchId = (await ensureSeed()).branch.id;
  vi.stubEnv("POS_STAFF_HOST", HOST);
  vi.stubEnv("POS_EDGE_SECRET", EDGE);
});
afterAll(() => vi.unstubAllEnvs());
beforeEach(async () => {
  turn += 1;
  for (const u of ["mai", "tuan", "hoa"]) await resetUser(u);
});

describe("T8A.1 máy chưa duyệt không dùng được PIN, không thấy tên nhân viên", () => {
  it("PIN đúng, PIN sai, tên không có đều nhận cùng một câu trả lời; không tính lần sai, không khóa ai", async () => {
    const key = newDeviceKey();
    const tries = [
      ["mai", "1111"],
      ["mai", "9999"],
      ["khong-co-ai", "1111"],
    ];
    const answers = [];
    for (const [u, p] of tries) {
      const res = await signIn(u, p, { key });
      expect(res.status).toBe(403);
      expect(cookieOf(res, "poscrm_sid")).toBeUndefined();
      answers.push(JSON.stringify(await res.json()));
    }
    expect(new Set(answers).size).toBe(1);
    expect(JSON.parse(answers[0]).error).toMatchObject({
      code: "DEVICE_PENDING",
      details: { deviceCode: deviceCode(key) },
    });
    const mai = await prisma.user.findUniqueOrThrow({ where: { username: "mai" } });
    expect(mai.failedAttempts).toBe(0);
  });

  it("ứng dụng Phục vụ chưa duyệt không nhận tên nhân viên; duyệt rồi thì thấy đúng chi nhánh", async () => {
    const key = newDeviceKey();
    const info = async () =>
      (await loginInfo(online("/api/auth/users", { key, app: true }), noParams)).json();
    expect(await info()).toMatchObject({ deviceApproved: false, users: [] });
    expect((await signIn("tuan", "3333", { key, app: true })).status).toBe(403);
    expect(await info()).toMatchObject({ deviceApproved: false, users: [] });
    const manager = await loginAs("hoa", "2222");
    const row = (await devices(manager)).list.find((d) => d.code === deviceCode(key))!;
    expect(row).toMatchObject({ kind: "app", waiting: true, userName: "Tuấn" });
    expect((await decide(manager, row.id, true)).status).toBe(200);
    const after = await info();
    expect(after).toMatchObject({ deviceApproved: true, branch: { id: branchId } });
    expect(after.users.map((u: { name: string }) => u.name)).toContain("Tuấn");
    const ok = await signIn("tuan", "3333", { key, app: true });
    expect(ok.status).toBe(200);
    expect((await ok.json()).user).toMatchObject({ branchId, roleCode: "WAITER" });
  });

  it("trình duyệt mới được cấp khóa riêng, cookie chỉ đi qua HTTPS, duyệt xong vào được bằng PIN", async () => {
    const first = await signIn("mai", "1111");
    const key = cookieOf(first, "poscrm_may")!;
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const raw = first.headers.getSetCookie().find((c) => c.startsWith("poscrm_may="))!;
    expect(raw).toMatch(/Secure/i);
    expect(raw).toMatch(/HttpOnly/i);
    const manager = await loginAs("hoa", "2222");
    const row = (await devices(manager)).list.find((d) => d.code === deviceCode(key))!;
    await decide(manager, row.id, true);
    const ok = await signIn("mai", "1111", { key });
    expect(ok.status).toBe(200);
    expect(ok.headers.getSetCookie().find((c) => c.startsWith("poscrm_sid="))).toMatch(/Secure/i);
    // PIN sai trên máy đã duyệt vẫn báo như cũ để nhân viên biết mình gõ nhầm
    expect((await (await signIn("mai", "0000", { key })).json()).error.message).toContain("Còn 4");
  });

  it("cơ sở dữ liệu không giữ khóa máy, chỉ giữ mã băm", async () => {
    const { key, id } = await approvedKey("mai", "1111");
    const row = await prisma.loginDevice.findUniqueOrThrow({ where: { id } });
    expect(JSON.stringify(row)).not.toContain(key);
  });

  it("trong mạng quán (không có tên miền) đăng nhập như cũ, không hỏi duyệt máy", async () => {
    const res = await loginRoute(
      request("/api/auth/login", { body: { username: "mai", secret: "1111" } }),
      noParams,
    );
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie().join()).not.toMatch(/Secure/i);
  });
});

describe("8A.3 chủ quán vào máy đầu tiên, ai được duyệt, thu hồi", () => {
  it("chủ quán có mật khẩu mạnh vào được từ máy chưa duyệt rồi tự duyệt; mật khẩu yếu hoặc sai thì không", async () => {
    const id = await userId("minh");
    const old = await prisma.user.findUniqueOrThrow({ where: { id } });
    try {
      const key = newDeviceKey();
      await prisma.user.update({
        where: { id },
        data: { loginMethod: "PASSWORD", passwordHash: await hashSecret("chuquan123") },
      });
      const weak = await signIn("minh", "chuquan123", { key });
      expect((await weak.json()).error.code).toBe("DEVICE_PENDING");
      await prisma.user.update({
        where: { id },
        data: { passwordHash: await hashSecret(STRONG) },
      });
      const wrong = await signIn("minh", STRONG + "x", { key });
      expect((await wrong.json()).error.code).toBe("DEVICE_PENDING");
      const ok = await signIn("minh", STRONG, { key });
      expect(ok.status).toBe(200);
      const token = cookieOf(ok, "poscrm_sid")!;
      const seen = await listApi(online("/api/devices", { key, token }), noParams);
      const mine = ((await seen.json()) as DeviceList).devices.find((d) => d.current)!;
      expect(mine).toMatchObject({ code: deviceCode(key), waiting: true });
      // Chủ quán khóa màn hình ở máy chưa duyệt thì đăng xuất hẳn, không để lại màn khóa có tên nhân viên
      const out = await logoutRoute(online("/api/auth/logout?lock=1", { key, token }), noParams);
      expect(cookieOf(out, "poscrm_lock")).toBeFalsy();
    } finally {
      await prisma.user.update({
        where: { id },
        data: {
          loginMethod: old.loginMethod,
          passwordHash: old.passwordHash,
          failedAttempts: 0,
          lockedUntil: null,
        },
      });
    }
  });

  it("đặt mật khẩu chủ quán lúc cài VPS: từ chối mật khẩu yếu, tắt tài khoản mẫu còn dùng PIN mẫu", async () => {
    const id = await userId("minh");
    const old = await prisma.user.findUniqueOrThrow({ where: { id } });
    const long = await userId("long");
    await prisma.user.update({ where: { id: long }, data: { pinHash: await hashSecret("8642") } });
    const db = prisma as never;
    try {
      await expect(setOwnerPassword(db, "minh", "chuquan123")).rejects.toThrow(/12 ký tự/);
      await expect(setOwnerPassword(db, "mai", STRONG)).rejects.toThrow(/Không có tài khoản/);
      expect(await setOwnerPassword(db, "Minh", STRONG, { fresh: true })).toEqual({
        name: "Minh",
        off: ["Hòa", "Mai", "Tuấn"],
      });
      expect((await signIn("minh", STRONG)).status).toBe(200);
      const kept = await prisma.user.findUniqueOrThrow({ where: { id: long } });
      expect(kept.active).toBe(true);
    } finally {
      await prisma.user.updateMany({
        where: { username: { in: ["hoa", "mai", "tuan"] } },
        data: { active: true },
      });
      await prisma.user.update({
        where: { id: long },
        data: { pinHash: await hashSecret("4444") },
      });
      await prisma.user.update({ where: { id }, data: { passwordHash: old.passwordHash } });
    }
  });

  it("chỉ quản lý và chủ quán xem, duyệt được; quản lý chi nhánh khác không thấy", async () => {
    const key = newDeviceKey();
    await signIn("mai", "1111", { key });
    const cashier = await loginAs("mai", "1111");
    expect((await listApi(request("/api/devices", { token: cashier }), noParams)).status).toBe(403);
    const manager = await loginAs("hoa", "2222");
    const row = (await devices(manager)).list.find((d) => d.code === deviceCode(key))!;
    expect((await decide(cashier, row.id, true)).status).toBe(403);
    const other = await prisma.branch.create({ data: { code: "MAY2", name: "Cơ sở khác" } });
    await prisma.loginDevice.update({ where: { id: row.id }, data: { branchId: other.id } });
    expect((await devices(manager)).list.some((d) => d.id === row.id)).toBe(false);
    expect((await decide(manager, row.id, true)).status).toBe(404);
    await prisma.loginDevice.delete({ where: { id: row.id } });
    await prisma.branch.update({ where: { id: other.id }, data: { active: false } });
  });

  it("báo ngay cho màn thu ngân khi có máy xin duyệt", async () => {
    const events: ServerEvent[] = [];
    const stop = subscribe((e) => events.push(e));
    const key = newDeviceKey();
    await signIn("mai", "1111", { key });
    stop();
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "device.request",
        branchId,
        data: expect.objectContaining({ code: deviceCode(key), userName: "Mai" }),
      }),
    );
  });

  it("thu hồi: phiên đang mở mất hiệu lực ngay, PIN đúng cũng không vào lại được, phải xin duyệt lại", async () => {
    const { key, id } = await approvedKey("mai", "1111");
    const token = cookieOf(await signIn("mai", "1111", { key }), "poscrm_sid")!;
    expect(await findSession(token)).not.toBeNull();
    const events: ServerEvent[] = [];
    const stop = subscribe((e) => events.push(e));
    const manager = await loginAs("hoa", "2222");
    expect((await decide(manager, id, false)).status).toBe(200);
    stop();
    expect(events.map((e) => e.type)).toContain("session.revoked");
    expect(await findSession(token)).toBeNull();
    expect((await signIn("mai", "1111", { key })).status).toBe(403);
    expect((await prisma.loginDevice.findUniqueOrThrow({ where: { id } })).state).toBe("PENDING");
    // Bấm Duyệt hai lần (hai quản lý cùng lúc) chỉ lần đầu có tác dụng
    const both = await Promise.all([decide(manager, id, true), decide(manager, id, true)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const logs = await prisma.auditLog.findMany({
      where: { entityId: id },
      select: { action: true },
    });
    expect(logs.map((l) => l.action).sort()).toEqual([
      "auth.device_approve",
      "auth.device_approve",
      "auth.device_revoke",
    ]);
  });
});

describe("T8A.2 cổng vào và địa chỉ máy khách", () => {
  const visit = (path: string, headers: Record<string, string>, method = "GET") =>
    proxy(new NextRequest("http://127.0.0.1:3000" + path, { headers, method }));
  const edge = { host: HOST, "x-pos-edge": EDGE, "x-forwarded-proto": "https" };

  it("tên miền chỉ mở khi đi qua cổng vào HTTPS", () => {
    expect(zone(HOST)).toBe("staff");
    expect(zone(HOST.toUpperCase() + ":443")).toBe("staff");
    expect(zone("khac.example")).toBe("unknown");
    expect(visit("/dang-nhap", edge).status).toBe(200);
    expect(visit("/dang-nhap", { host: HOST }).status).toBe(404);
    expect(visit("/dang-nhap", { ...edge, "x-pos-edge": "sai" }).status).toBe(404);
    expect(visit("/dang-nhap", { ...edge, "x-forwarded-proto": "http" }).status).toBe(404);
    // Giả tên máy trong mạng quán qua cổng vào thì bị chặn
    expect(visit("/dang-nhap", { ...edge, host: "192.168.1.10" }).status).toBe(404);
    const away = visit("/quan-ly", edge);
    expect(away.headers.get("location")).toBe(`https://${HOST}/dang-nhap`);
  });

  it("đặt POS_STAFF_HOST trống không vô tình mở cho yêu cầu thiếu tên máy", () => {
    vi.stubEnv("POS_STAFF_HOST", "");
    expect(zone("")).toBe("unknown");
    vi.stubEnv("POS_STAFF_HOST", HOST);
  });

  it("tự thêm địa chỉ giả vào đầu X-Forwarded-For không vượt được giới hạn đăng nhập", () => {
    const codes = Array.from(
      { length: 45 },
      (_, i) =>
        visit(
          "/api/auth/login",
          { ...edge, "x-forwarded-for": `10.9.8.${i}, 198.51.100.7` },
          "POST",
        ).status,
    );
    expect(codes.slice(0, 40).every((c) => c === 200)).toBe(true);
    expect(codes.slice(40).every((c) => c === 429)).toBe(true);
  });

  it("đổi địa chỉ IPv6 trong cùng một dải vẫn bị tính chung", () => {
    expect(limitKey("2001:db8:1:2:aaaa::1")).toBe(limitKey("2001:0db8:1:2:bbbb:cccc:dddd:eeee"));
    expect(limitKey("2001:db8:1:3::1")).not.toBe(limitKey("2001:db8:1:2::1"));
    expect(limitKey("::1")).toBe("0:0:0:0::/64");
    expect(limitKey("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(limitKey("203.0.113.9")).toBe("203.0.113.9");
    expect(limitKey(null)).toBe("local");
  });

  it("chấm công và đặt món online mở trên tên miền của quán, không mở cho tên miền khác", async () => {
    vi.stubEnv("POS_QR_ATTENDANCE_ENABLED", "true");
    const punch = async (host: string) => {
      const res = await clockApi(
        request("/api/clock", {
          body: { op: "x" },
          headers: { host, "idempotency-key": "cham-cong-ten-mien-1" },
        }),
        noParams,
      );
      return ((await res.json()) as { error: { message: string } }).error.message;
    };
    expect(await punch("khac.example")).toMatch(/địa chỉ của quán/);
    expect(await punch(HOST)).toMatch(/Cần quét QR mới/);
    const shop = async (host: string) => {
      const res = await shopApi(
        request("/api/storefront", { body: { op: "x" }, headers: { host } }),
        noParams,
      );
      return ((await res.json()) as { error: { message: string } }).error.message;
    };
    expect(await shop("khac.example")).toMatch(/không có quyền/);
    expect(await shop(HOST)).not.toMatch(/không có quyền/);
    vi.stubEnv("POS_QR_ATTENDANCE_ENABLED", "false");
    // Mã QR dán bàn và mã chấm công dẫn khách, nhân viên tới tên miền của quán
    expect(guestBase()).toBe("https://" + HOST);
  });

  it("nhật ký ghi địa chỉ do cổng vào đặt, không ghi địa chỉ máy khách tự khai", async () => {
    const { key } = await approvedKey("mai", "1111");
    await signIn("mai", "1111", { key, ip: "1.1.1.1, 198.51.100.9" });
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: "auth.login" },
      orderBy: { id: "desc" },
    });
    expect(log.ip).toBe("198.51.100.9");
  });

  it("một địa chỉ chỉ gửi được 10 yêu cầu duyệt trong 10 phút, không làm ngập danh sách chờ", async () => {
    const before = await prisma.loginDevice.count();
    for (let i = 0; i < 14; i++) await signIn("mai", "1111", { key: newDeviceKey() });
    expect((await prisma.loginDevice.count()) - before).toBe(10);
  });
});
