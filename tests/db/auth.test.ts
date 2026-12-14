import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { login } from "@/modules/auth/login";
import { findSession } from "@/modules/auth/session";
import { ensureSeed, loginAs, request, noParams, resetUser, userId } from "./helpers";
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
