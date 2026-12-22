import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { login } from "@/modules/auth/login";
import { findSession, createSession, SESSION_COOKIE } from "@/modules/auth/session";
import { GET as loginList } from "@/app/api/auth/users/route";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { POST as logoutRoute } from "@/app/api/auth/logout/route";
import { ensureSeed, loginAs, request, noParams, params, resetUser, userId } from "./helpers";
import { PUT as updateUserApi } from "@/app/api/admin/users/[id]/route";
import { GET as me } from "@/app/api/auth/me/route";
import { authorize } from "@/server/auth";
import { P } from "@/modules/auth/permissions";

beforeAll(async () => {
  await ensureSeed();
});

// T0.4 Đăng nhập: đúng PIN vào được; sai PIN bị từ chối; sai nhiều lần bị khóa tạm
describe("T0.4 đăng nhập bằng PIN", () => {
  it("đúng PIN thì có phiên, sai PIN bị từ chối", async () => {
    await resetUser("mai");
    const id = await userId("mai");
    const ok = await login({ userId: id, secret: "1111" });
    const s = await findSession(ok.token);
    expect(s?.displayName).toBe("Mai");
    expect(s?.roleCode).toBe("CASHIER");
    await expect(login({ userId: id, secret: "9999" })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("sai 5 lần thì bị khóa tạm, đúng PIN cũng không vào được", async () => {
    await resetUser("tuan");
    const id = await userId("tuan");
    for (let i = 0; i < 4; i++) {
      await expect(login({ userId: id, secret: "0000" })).rejects.toMatchObject({
        code: "UNAUTHORIZED",
      });
    }
    await expect(login({ userId: id, secret: "0000" })).rejects.toMatchObject({ code: "LOCKED" });
    await expect(login({ userId: id, secret: "3333" })).rejects.toMatchObject({ code: "LOCKED" });
    const u = await prisma.user.findUniqueOrThrow({ where: { id } });
    expect(u.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
    const logs = await prisma.auditLog.findMany({ where: { entityId: id, action: "auth.locked" } });
    expect(logs.length).toBe(1);
    await resetUser("tuan");
  });

  it("gửi dồn 60 mã sai cùng lúc: chỉ 5 mã được kiểm tra rồi khóa, mã đúng nằm trong loạt cũng không vào được", async () => {
    await resetUser("long");
    const id = await userId("long");
    const before = await prisma.auditLog.count({
      where: { entityId: id, action: { in: ["auth.login_failed", "auth.locked"] } },
    });
    const pins = [...Array.from({ length: 60 }, (_, i) => String(9000 + i)), "4444"];
    const tries = await Promise.allSettled(pins.map((secret) => login({ userId: id, secret })));
    const codes = tries.map((t) => (t.status === "rejected" ? t.reason.code : "OK"));
    expect(codes.filter((c) => c === "UNAUTHORIZED")).toHaveLength(4);
    expect(codes.filter((c) => c === "LOCKED")).toHaveLength(57);
    const u = await prisma.user.findUniqueOrThrow({ where: { id } });
    expect(u.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
    expect(
      await prisma.auditLog.count({
        where: { entityId: id, action: { in: ["auth.login_failed", "auth.locked"] } },
      }),
    ).toBe(before + 5);
    await resetUser("long");
  });

  it("Phục vụ đăng nhập trên app, không có phiên web và không dùng lại được cookie cũ", async () => {
    await resetUser("tuan");
    const id = await userId("tuan");
    const branchId = (await ensureSeed()).branch.id;
    const mobile = { "x-client": "app" };
    const browser = { "x-client": "app", "sec-fetch-mode": "cors", origin: "http://localhost" };
    const accounts = async (headers: Record<string, string>) => {
      const r = await loginList(request("/api/auth/users", { headers }), noParams);
      expect(r.status).toBe(200);
      return (await r.json()).users.map((u: { id: string }) => u.id);
    };
    expect(await accounts({})).toEqual([]);
    expect(await accounts(browser)).not.toContain(id);
    const total = await prisma.branch.count({ where: { active: true, deletedAt: null } });
    if (total === 1) expect(await accounts(mobile)).toContain(id);
    else expect(await accounts(mobile)).toEqual([]);
    const signIn = (body: object, headers: Record<string, string> = {}) =>
      loginRoute(
        request("/api/auth/login", { body: { ...body, secret: "3333" }, headers }),
        noParams,
      );
    const before = await prisma.session.count({ where: { userId: id } });
    for (const response of [
      await signIn({ userId: id, client: "app" }),
      await signIn({ username: "tuan", branchId }),
      await signIn({ userId: id }, browser),
    ]) {
      expect(response.status).toBe(403);
      expect(response.headers.get("set-cookie")).toBeNull();
      expect((await response.json()).error.message).toContain("ứng dụng Phục vụ");
    }
    expect(await prisma.session.count({ where: { userId: id } })).toBe(before);

    const old = await createSession({ userId: id, branchId, hours: 1 });
    expect(await findSession(old.token)).toBeNull();
    const oldMobile = await createSession({
      userId: await userId("hoa"),
      branchId,
      hours: 1,
      client: "app",
    });
    expect(await findSession(oldMobile.token)).toBeNull();
    const response = await signIn({ userId: id }, mobile);
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toBeNull();
    const body = await response.json();
    expect(body.home).toBe("/phuc-vu");
    expect(body.user.roleCode).toBe("WAITER");
    expect(body.token).toBeTruthy();
    const checkMe = (headers: Record<string, string>) =>
      me(request("/api/auth/me", { headers }), noParams);
    const bearer = { authorization: "Bearer " + body.token };
    for (const token of [old.token, body.token]) {
      expect((await checkMe({ cookie: SESSION_COOKIE + "=" + token })).status).toBe(401);
    }
    expect((await checkMe({ authorization: "Bearer " + old.token })).status).toBe(401);
    expect((await checkMe({ ...bearer, ...browser })).status).toBe(401);
    const current = await checkMe(bearer);
    expect(current.status).toBe(200);
    expect(await current.json()).toMatchObject({ user: { roleCode: "WAITER" }, home: "/phuc-vu" });
    const out = await logoutRoute(
      request("/api/auth/logout", { method: "POST", headers: bearer }),
      noParams,
    );
    expect(out.status).toBe(200);
    expect((await checkMe(bearer)).status).toBe(401);
  });

  it("chủ quán đăng nhập bằng mật khẩu", async () => {
    const token = await loginAs("minh", "chuquan123");
    const s = await findSession(token);
    expect(s?.roleCode).toBe("OWNER");
    expect(s?.loginMethod).toBe("PASSWORD");
  });

  it("API dùng được mã phiên qua tiêu đề Bearer (cho ứng dụng phục vụ)", async () => {
    const token = await loginAs("mai", "1111");
    const res = await me(
      request("/api/auth/me", { headers: { authorization: `Bearer ${token}` } }),
      noParams,
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.user.name).toBe("Mai");
  });

  it("không có phiên thì API trả 401 dạng JSON", async () => {
    const res = await me(request("/api/auth/me"), noParams);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error.code).toBe("UNAUTHORIZED");
  });
});

// T0.6 Duyệt bằng PIN quản lý: PIN của người không có quyền duyệt bị từ chối
describe("T0.6 duyệt bằng PIN quản lý", () => {
  it("thu ngân cần PIN quản lý để giảm giá; quản lý duyệt được, phục vụ thì không", async () => {
    const cashier = (await findSession(await loginAs("mai", "1111")))!;
    expect(cashier.grants[P.VOID_DISCOUNT]).toBe("APPROVAL");
    await expect(authorize(cashier, P.VOID_DISCOUNT)).rejects.toMatchObject({
      code: "APPROVAL_REQUIRED",
    });

    const manager = await userId("hoa");
    const r = await authorize(cashier, P.VOID_DISCOUNT, { userId: manager, pin: "2222" });
    expect(r.approvedBy?.name).toBe("Hòa");

    await expect(
      authorize(cashier, P.VOID_DISCOUNT, { userId: manager, pin: "0000" }),
    ).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    await resetUser("hoa");
    const waiter = await userId("tuan");
    await expect(
      authorize(cashier, P.VOID_DISCOUNT, { userId: waiter, pin: "3333" }),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("người không có quyền thì bị chặn hẳn, không hỏi PIN", async () => {
    const kitchen = (await findSession(await loginAs("long", "4444")))!;
    await expect(authorize(kitchen, P.PAYMENT)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("thời hạn phiên và đổi mã đăng nhập", () => {
  const hour = 3600_000;
  /** Giả lập phiên đăng nhập từ `createdAgo` trước, lần dùng gần nhất `seenAgo` trước. */
  const age = (id: string, createdAgo: number, seenAgo: number, life: number) =>
    prisma.session.update({
      where: { id },
      data: {
        createdAt: new Date(Date.now() - createdAgo),
        lastSeenAt: new Date(Date.now() - seenAgo),
        expiresAt: new Date(Date.now() - seenAgo + life),
      },
    });
  const left = async (id: string) =>
    (await prisma.session.findUniqueOrThrow({ where: { id } })).expiresAt.getTime() - Date.now();

  it("gia hạn nhiều lần không làm phiên dài thêm; phiên đã phình to thì về đúng cài đặt", async () => {
    const { branch } = await ensureSeed();
    const { token, session } = await createSession({
      userId: await userId("mai"),
      branchId: branch.id,
      hours: 24,
    });
    for (let day = 1; day <= 3; day++) {
      await age(session.id, day * 20 * hour, 20 * hour, 24 * hour);
      expect(await findSession(token)).not.toBeNull();
      expect(Math.abs((await left(session.id)) - 24 * hour)).toBeLessThan(60_000);
    }
    await age(session.id, 60 * 24 * hour, hour, 90 * 24 * hour);
    expect(await findSession(token)).not.toBeNull();
    expect(Math.abs((await left(session.id)) - 24 * hour)).toBeLessThan(60_000);
    await age(session.id, 60 * 24 * hour, 25 * hour, 24 * hour);
    expect(await findSession(token)).toBeNull();
  });

  it("chủ quán đổi PIN thì máy cũ của nhân viên bị đẩy ra; tự đổi mật khẩu thì giữ máy đang dùng", async () => {
    await resetUser("mai");
    const { branch } = await ensureSeed();
    const save = async (username: string, token: string, secret?: string) => {
      const u = await prisma.user.findUniqueOrThrow({
        where: { username },
        include: { branchRoles: { where: { branchId: branch.id } } },
      });
      const res = await updateUserApi(
        request(`/api/admin/users/${u.id}`, {
          token,
          method: "PUT",
          body: {
            displayName: u.displayName,
            username,
            roleId: u.branchRoles[0].roleId,
            loginMethod: u.loginMethod,
            secret,
          },
        }),
        params({ id: u.id }),
      );
      expect(res.status).toBe(200);
    };
    const owner = await loginAs("minh", "chuquan123");
    const ownerElsewhere = await loginAs("minh", "chuquan123");
    const phone = await loginAs("mai", "1111");
    try {
      await save("mai", owner); // chỉ sửa thông tin, không đổi mã
      expect(await findSession(phone)).not.toBeNull();
      await save("mai", owner, "7391");
      expect(await findSession(phone)).toBeNull();
      expect(await findSession(await loginAs("mai", "7391"))).not.toBeNull();
      await save("minh", owner, "chuquan123");
      expect(await findSession(owner)).not.toBeNull();
      expect(await findSession(ownerElsewhere)).toBeNull();
    } finally {
      await save("mai", owner, "1111");
    }
  });
});
