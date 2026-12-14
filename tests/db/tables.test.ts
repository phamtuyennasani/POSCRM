import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { findSession } from "@/modules/auth/session";
import { actorOf } from "@/server/auth";
import {
  bulkCreateTables,
  deleteTable,
  listAreasAndTables,
  saveArea,
  saveTable,
} from "@/modules/tables/tables";
import { ensureSeed, loginAs } from "./helpers";

let actor: ReturnType<typeof actorOf>;

beforeAll(async () => {
  await ensureSeed();
  const s = (await findSession(await loginAs("minh", "chuquan123")))!;
  actor = actorOf(s, { deviceName: null, ip: null, userAgent: null, token: null });
});

describe("1A.2 khu vực và bàn", () => {
  it("thêm bàn hàng loạt theo tên và số bắt đầu; tên trùng bị từ chối", async () => {
    const area = await saveArea(actor, null, { name: "Tầng 1 thử", active: true });
    const r = await bulkCreateTables(actor, {
      areaId: area.id,
      prefix: "T1-",
      start: 1,
      count: 5,
      seats: 4,
    });
    expect(r.count).toBe(5);
    const { tables } = await listAreasAndTables(actor.branchId);
    expect(tables.filter((t) => t.areaId === area.id).map((t) => t.name)).toEqual([
      "T1-1",
      "T1-2",
      "T1-3",
      "T1-4",
      "T1-5",
    ]);
    await expect(
      bulkCreateTables(actor, { areaId: area.id, prefix: "T1-", start: 5, count: 2, seats: 4 }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(
      saveTable(actor, null, { name: "T1-1", areaId: area.id, seats: 2, active: true }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
    });
  });

  it("bàn đã có đơn không xóa được, chỉ ngừng dùng", async () => {
    const t = await prisma.diningTable.findFirstOrThrow({ where: { name: "T1-2" } });
    const order = await prisma.order.create({
      data: {
        branchId: actor.branchId,
        code: "TEST-BAN-1",
        businessDay: "2026-12-14",
        status: "COMPLETED",
      },
    });
    await prisma.orderTable.create({
      data: { orderId: order.id, tableId: t.id, releasedAt: new Date() },
    });
    await expect(deleteTable(actor, t.id)).rejects.toMatchObject({ code: "CONFLICT" });
    const free = await prisma.diningTable.findFirstOrThrow({ where: { name: "T1-3" } });
    await deleteTable(actor, free.id);
    expect(
      (await prisma.diningTable.findUniqueOrThrow({ where: { id: free.id } })).deletedAt,
    ).not.toBeNull();
  });
});
