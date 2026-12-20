import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { findSession } from "@/modules/auth/session";
import { actorOf } from "@/server/auth";
import { updateSettings, getSettings } from "@/modules/settings/settings";
import { savePermissionMatrix } from "@/modules/users/roles";
import { setUserActive } from "@/modules/users/users";
import { P } from "@/modules/auth/permissions";
import { ensureSeed, loginAs, userId } from "./helpers";

beforeAll(async () => {
  await ensureSeed();
});

async function ownerActor() {
  const s = (await findSession(await loginAs("minh", "chuquan123")))!;
  return actorOf(s, { deviceName: "Máy thử", ip: "127.0.0.1", userAgent: "vitest", token: null });
}

// T0.7 Nhật ký: thao tác nhạy cảm tạo đúng một dòng có trước và sau.
describe("T0.7 nhật ký thao tác", () => {
  it("đổi cài đặt tạo đúng một dòng, có giá trị trước và sau", async () => {
    const actor = await ownerActor();
    const old = (await getSettings(actor.branchId))["day.cutoff"];
    const next = old === "05:00" ? "04:00" : "05:00";
    const since = new Date();
    await updateSettings(actor, { "day.cutoff": next });
    const rows = await prisma.auditLog.findMany({
      where: { action: "settings.update", createdAt: { gte: since } },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].before).toEqual({ "Giờ cắt ngày bán hàng": old });
    expect(rows[0].after).toEqual({ "Giờ cắt ngày bán hàng": next });
    expect(rows[0].userId).toBe(actor.userId);
    expect(rows[0].deviceName).toBe("Máy thử");
    // Lưu lại đúng giá trị cũ cũng là một thao tác; lưu mà không đổi gì thì không ghi.
    await updateSettings(actor, { "day.cutoff": old });
    const since2 = new Date();
    await updateSettings(actor, { "day.cutoff": old });
    expect(
      await prisma.auditLog.count({
        where: { action: "settings.update", createdAt: { gte: since2 } },
      }),
    ).toBe(0);
  });

  it("đổi quyền vai trò ghi một dòng cho mỗi quyền đổi, có trước và sau", async () => {
    const actor = await ownerActor();
    const cashierRole = await prisma.role.findFirstOrThrow({
      where: { code: "CASHIER", branchId: actor.branchId },
    });
    const since = new Date();
    await savePermissionMatrix(actor, { [cashierRole.id]: { [P.REFUND]: "APPROVAL" } });
    const rows = await prisma.auditLog.findMany({
      where: { action: "role.permissions", createdAt: { gte: since } },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].before).toBeTruthy();
    expect(rows[0].after).toBeTruthy();
    await savePermissionMatrix(actor, { [cashierRole.id]: { [P.REFUND]: null } });
  });

  it("ngừng người dùng ghi một dòng trước: đang dùng, sau: không", async () => {
    const actor = await ownerActor();
    const id = await userId("tuan");
    const since = new Date();
    await setUserActive(actor, id, false);
    await setUserActive(actor, id, true);
    const rows = await prisma.auditLog.findMany({
      where: {
        entityId: id,
        action: { in: ["user.deactivate", "user.activate"] },
        createdAt: { gte: since },
      },
      orderBy: { id: "asc" },
    });
    expect(rows.map((r) => r.action)).toEqual(["user.deactivate", "user.activate"]);
    expect(rows[0].before).toEqual({ dang_dung: true });
    expect(rows[0].after).toEqual({ dang_dung: false });
  });
});
