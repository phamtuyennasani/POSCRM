import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { findSession } from "@/modules/auth/session";
import { actorOf } from "@/server/auth";
import { createCategory } from "@/modules/menu/categories";
import { bulkUpdateProducts, listProducts, saveProduct } from "@/modules/menu/products";
import { saveArea, bulkCreateTables } from "@/modules/tables/tables";
import { addItems, cancelItem, openOrder, sendToKitchen } from "@/modules/orders/orders";
import { updateSettings } from "@/modules/settings/settings";
import { getCatalog } from "@/modules/menu/catalog";
import { saveStation, stationsOverview } from "@/modules/system/printers";
import { getTemplateOptions, saveTemplate } from "@/modules/printing/template-service";
import { TEMPLATE_DEFAULTS } from "@/modules/printing/templates";
import type { PrintDoc } from "@/modules/printing/document";
import * as templatesRoute from "@/app/api/admin/print-templates/route";
import * as templateRoute from "@/app/api/admin/print-templates/[kind]/route";
import * as previewRoute from "@/app/api/admin/print-templates/[kind]/preview/route";
import * as testRoute from "@/app/api/admin/print-templates/[kind]/test/route";
import * as resetRoute from "@/app/api/admin/print-templates/[kind]/reset/route";
import { ensureSeed, loginAs, noParams, params, request, resetUser } from "./helpers";

// 1A.3.1 đến 1A.3.6: khu chế biến, máy in, tùy chọn in bếp, mẫu in.

let actor: ReturnType<typeof actorOf>;
let owner = "";
let cashier = "";
const ids: Record<string, string> = {};
let tables: string[] = [];

beforeAll(async () => {
  await ensureSeed();
  await resetUser("mai");
  owner = await loginAs("minh", "chuquan123");
  cashier = await loginAs("mai", "1111");
  const s = (await findSession(owner))!;
  actor = actorOf(s, { deviceName: null, ip: null, userAgent: null, token: null });
  const printer = await prisma.printer.findFirstOrThrow({
    where: { branchId: actor.branchId, host: "file" },
  });
  ids.printer = printer.id;
  ids.printer2 = (
    await prisma.printer.create({
      data: {
        branchId: actor.branchId,
        name: "MI máy dự phòng",
        host: "file",
        port: 0,
        purposes: ["kitchen"],
      },
    })
  ).id;
  ids.grill = (
    await saveStation(actor, null, {
      name: "MI bếp nướng",
      printerId: printer.id,
      backupPrinterId: null,
      sortOrder: 50,
      active: true,
    })
  ).id;
  ids.bar = (
    await saveStation(actor, null, {
      name: "MI quầy nước",
      printerId: printer.id,
      backupPrinterId: null,
      sortOrder: 51,
      active: true,
    })
  ).id;
  ids.food = (await createCategory(actor, { name: "MI món nướng", active: true })).id;
  ids.sub = (
    await createCategory(actor, { name: "MI nướng xiên", parentId: ids.food, active: true })
  ).id;
  ids.drink = (await createCategory(actor, { name: "MI nước", active: true })).id;
  const mk = async (name: string, categoryId: string, price: number, extra: object = {}) =>
    (
      await saveProduct(actor, null, {
        name,
        categoryId,
        price,
        unit: "phần",
        kind: "NORMAL",
        taxRate: "DEFAULT",
        active: true,
        ...extra,
      } as never)
    ).id;
  ids.ribs = await mk("MI sườn nướng", ids.food, 120000);
  ids.skewer = await mk("MI xiên bò", ids.sub, 30000);
  ids.lemon = await mk("MI nước chanh", ids.drink, 25000);
  ids.combo = (
    await saveProduct(actor, null, {
      name: "MI combo nướng",
      categoryId: ids.food,
      price: 170000,
      unit: "set",
      kind: "COMBO",
      taxRate: "DEFAULT",
      active: true,
      combo: {
        items: [
          { productId: ids.ribs, quantity: 1 },
          { productId: ids.lemon, quantity: 1 },
        ],
        groups: [],
      },
    } as never)
  ).id;
  const area = await saveArea(actor, null, { name: "MI khu thử", active: true });
  await bulkCreateTables(actor, { areaId: area.id, prefix: "MI", start: 1, count: 6, seats: 4 });
  tables = (
    await prisma.diningTable.findMany({ where: { areaId: area.id }, orderBy: { sortOrder: "asc" } })
  ).map((t) => t.id);
});

afterAll(async () => {
  await updateSettings(actor, { "kitchen.splitCombo": true });
  await prisma.outboxJob.deleteMany({
    where: { type: "print", status: "PENDING", dedupeKey: { startsWith: "kt:" } },
  });
  await prisma.outboxJob.deleteMany({
    where: { type: "print", status: "PENDING", dedupeKey: { startsWith: "print:template:" } },
  });
});

async function printDocsOf(orderId: string) {
  const tickets = await prisma.kitchenTicket.findMany({
    where: { orderId },
    orderBy: { createdAt: "asc" },
  });
  const jobs = await prisma.outboxJob.findMany({
    where: { id: { in: tickets.map((t) => t.printJobId!).filter(Boolean) } },
  });
  return tickets.map((t) => {
    const job = jobs.find((j) => j.id === t.printJobId);
    const payload = job?.payload as { doc: PrintDoc; copies: number } | undefined;
    return { ticket: t, doc: payload?.doc, copies: payload?.copies };
  });
}

function docText(doc: PrintDoc | undefined) {
  return (doc?.blocks ?? [])
    .map((b) =>
      b.type === "text" ? b.text : b.type === "cols" ? b.cols.map((c) => c.text).join(" ") : "",
    )
    .join("\n");
}

describe("1A.3.1 gán nhóm món, từng món về khu chế biến", () => {
  it("gán nhóm cho khu ở trang khu chế biến: nhóm con theo nhóm cha, món gán riêng được ưu tiên", async () => {
    await saveStation(actor, ids.grill, {
      name: "MI bếp nướng",
      printerId: ids.printer,
      backupPrinterId: null,
      sortOrder: 50,
      active: true,
      categoryIds: [ids.food],
    });
    await saveStation(actor, ids.bar, {
      name: "MI quầy nước",
      printerId: ids.printer,
      backupPrinterId: null,
      sortOrder: 51,
      active: true,
      categoryIds: [ids.drink],
    });
    const products = await listProducts(actor.branchId, { status: "all" });
    const st = (pid: string) => products.find((p) => p.id === pid)!.stationId;
    expect(st(ids.ribs)).toBe(ids.grill);
    expect(st(ids.skewer)).toBe(ids.grill); // nhóm con theo nhóm cha
    expect(st(ids.lemon)).toBe(ids.bar);

    const overview = await stationsOverview(actor.branchId);
    const grill = overview.stations.find((s) => s.id === ids.grill)!;
    expect(grill.categoryIds).toEqual([ids.food]);
    expect(grill.productCount).toBe(2);

    // Bỏ nhóm khỏi khu: nhóm không còn khu
    await saveStation(actor, ids.bar, {
      name: "MI quầy nước",
      printerId: ids.printer,
      backupPrinterId: null,
      sortOrder: 51,
      active: true,
      categoryIds: [],
    });
    expect(
      (await prisma.category.findUniqueOrThrow({ where: { id: ids.drink } })).stationId,
    ).toBeNull();
    // Không gửi danh sách nhóm thì giữ nguyên cách gán
    await saveStation(actor, ids.grill, {
      name: "MI bếp nướng",
      printerId: ids.printer,
      backupPrinterId: null,
      sortOrder: 50,
      active: true,
    });
    expect((await prisma.category.findUniqueOrThrow({ where: { id: ids.food } })).stationId).toBe(
      ids.grill,
    );
  });

  it("đổi khu chế biến hàng loạt trên danh sách món, đưa về theo nhóm món", async () => {
    await bulkUpdateProducts(actor, { ids: [ids.lemon, ids.skewer], stationId: ids.bar });
    let products = await listProducts(actor.branchId, { status: "all" });
    expect(products.find((p) => p.id === ids.lemon)!.stationId).toBe(ids.bar);
    expect(products.find((p) => p.id === ids.skewer)!.stationId).toBe(ids.bar);
    await bulkUpdateProducts(actor, { ids: [ids.skewer], stationId: null });
    products = await listProducts(actor.branchId, { status: "all" });
    expect(products.find((p) => p.id === ids.skewer)!.stationId).toBe(ids.grill);
    const log = await prisma.auditLog.findFirst({
      where: { action: "product.bulk" },
      orderBy: { createdAt: "desc" },
    });
    expect(log?.after).toMatchObject({ khu: "theo nhóm món" });
  });
});

describe("1A.3.2 máy in chính và dự phòng", () => {
  it("máy in dự phòng phải khác máy in chính; nhóm món không có thì báo lỗi", async () => {
    await expect(
      saveStation(actor, ids.grill, {
        name: "MI bếp nướng",
        printerId: ids.printer,
        backupPrinterId: ids.printer,
        sortOrder: 50,
        active: true,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      saveStation(actor, ids.grill, {
        name: "MI bếp nướng",
        printerId: ids.printer,
        backupPrinterId: null,
        sortOrder: 50,
        active: true,
        categoryIds: ["0".repeat(26)],
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("1A.3.3 tùy chọn in bếp", () => {
  it("số bản và mỗi món một phiếu theo khu; máy dự phòng đi kèm lệnh in", async () => {
    await saveStation(actor, ids.grill, {
      name: "MI bếp nướng",
      printerId: ids.printer,
      backupPrinterId: ids.printer2,
      sortOrder: 50,
      active: true,
      copies: 2,
      oneItemPerTicket: true,
    });
    const o = await openOrder(actor, { type: "DINE_IN", tableIds: [tables[0]], guestCount: 2 });
    await addItems(actor, o.id, null, [
      { productId: ids.ribs },
      { productId: ids.skewer, quantity: 3 },
      { productId: ids.lemon },
    ]);
    await sendToKitchen(actor, o.id, null);
    const printed = await printDocsOf(o.id);
    const grill = printed.filter((p) => p.ticket.stationId === ids.grill);
    expect(grill).toHaveLength(2); // mỗi món một phiếu
    expect(grill.every((p) => p.copies === 2)).toBe(true);
    const bar = printed.filter((p) => p.ticket.stationId === ids.bar);
    expect(bar).toHaveLength(1);
    expect(bar[0].copies).toBe(1);
    const job = await prisma.outboxJob.findUniqueOrThrow({
      where: { id: grill[0].ticket.printJobId! },
    });
    expect((job.payload as { backupPrinterId: string }).backupPrinterId).toBe(ids.printer2);
    const log = await prisma.auditLog.findFirst({
      where: { action: "station.save", entityId: ids.grill },
      orderBy: { createdAt: "desc" },
    });
    expect(log?.after).toMatchObject({ so_ban: 2, moi_mon_mot_phieu: true });
    await saveStation(actor, ids.grill, {
      name: "MI bếp nướng",
      printerId: ids.printer,
      backupPrinterId: null,
      sortOrder: 50,
      active: true,
      copies: 1,
      oneItemPerTicket: false,
    });
  });

  it("số bản ngoài 1 đến 5 bị từ chối", async () => {
    await expect(
      saveStation(actor, ids.grill, {
        name: "MI bếp nướng",
        printerId: ids.printer,
        backupPrinterId: null,
        sortOrder: 50,
        active: true,
        copies: 9,
      }),
    ).rejects.toThrow();
  });

  it("tách món combo về đúng khu, tắt thì cả combo về khu của combo", async () => {
    await updateSettings(actor, { "kitchen.splitCombo": true });
    const a = await openOrder(actor, { type: "DINE_IN", tableIds: [tables[1]], guestCount: 2 });
    await addItems(actor, a.id, null, [{ productId: ids.combo }]);
    let children = await prisma.orderItem.findMany({
      where: { orderId: a.id, parentId: { not: null } },
    });
    expect(Object.fromEntries(children.map((c) => [c.productId, c.stationId]))).toEqual({
      [ids.ribs]: ids.grill,
      [ids.lemon]: ids.bar,
    });

    await updateSettings(actor, { "kitchen.splitCombo": false });
    const b = await openOrder(actor, { type: "DINE_IN", tableIds: [tables[2]], guestCount: 2 });
    await addItems(actor, b.id, null, [{ productId: ids.combo }]);
    children = await prisma.orderItem.findMany({
      where: { orderId: b.id, parentId: { not: null } },
    });
    expect(children.map((c) => c.stationId)).toEqual([ids.grill, ids.grill]);
    await sendToKitchen(actor, b.id, null);
    const tickets = await prisma.kitchenTicket.findMany({ where: { orderId: b.id } });
    expect(tickets.map((t) => t.stationId)).toEqual([ids.grill]);
    // Thực đơn ở thu ngân hiện đúng khu sẽ nhận món trong combo
    const comboOf = async () =>
      (await getCatalog(actor.branchId)).products.find((p) => p.id === ids.combo)!.combo!.items;
    expect((await comboOf()).map((i) => i.stationId)).toEqual([ids.grill, ids.grill]);
    await updateSettings(actor, { "kitchen.splitCombo": true });
    expect((await comboOf()).map((i) => i.stationId)).toEqual([ids.grill, ids.bar]);
  });
});

describe("1A.3.4, 1A.3.5 lưu mẫu in, phiếu bếp in theo mẫu", () => {
  it("lưu mẫu: khóa thiếu giữ như cũ, khóa lạ hoặc sai kiểu bị từ chối, có nhật ký", async () => {
    const saved = await saveTemplate(actor, "RECEIPT", {
      greeting: "Hẹn gặp lại!",
      showPhone: false,
    });
    expect(saved.greeting).toBe("Hẹn gặp lại!");
    expect(saved.showPhone).toBe(false);
    expect(saved.showStoreName).toBe(true);
    const again = await saveTemplate(actor, "RECEIPT", { fontScale: "large" });
    expect(again.greeting).toBe("Hẹn gặp lại!");
    expect((await getTemplateOptions(actor.branchId, "RECEIPT")).fontScale).toBe("large");
    await expect(saveTemplate(actor, "RECEIPT", { hack: 1 })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await expect(saveTemplate(actor, "RECEIPT", { showLogo: "có" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    const log = await prisma.auditLog.findFirst({
      where: { action: "print_template.save", entityId: "RECEIPT" },
      orderBy: { createdAt: "desc" },
    });
    expect(log?.before).toEqual({ fontScale: "normal" });
    expect(log?.after).toEqual({ fontScale: "large" });
  });

  it("phiếu bếp và phiếu hủy in theo mẫu đã lưu", async () => {
    await saveTemplate(actor, "KITCHEN", { title: "BẾP LÀM MÓN", showNotes: false });
    await saveTemplate(actor, "CANCEL", { title: "NGỪNG LÀM MÓN" });
    const o = await openOrder(actor, { type: "DINE_IN", tableIds: [tables[3]], guestCount: 2 });
    const r = await addItems(actor, o.id, null, [{ productId: ids.ribs, note: "Thật chín" }]);
    await sendToKitchen(actor, o.id, null);
    await cancelItem(actor, o.id, null, r.itemIds[0], { reason: "Khách đổi món" }, null);
    const printed = await printDocsOf(o.id);
    const order = printed.find((p) => p.ticket.kind === "ORDER")!;
    const cancel = printed.find((p) => p.ticket.kind === "CANCEL")!;
    expect(docText(order.doc)).toContain("BẾP LÀM MÓN");
    expect(docText(order.doc)).not.toContain("Thật chín");
    expect(docText(cancel.doc)).toContain("NGỪNG LÀM MÓN");
    expect(docText(cancel.doc)).toContain("Lý do: Khách đổi món");
    await saveTemplate(actor, "KITCHEN", TEMPLATE_DEFAULTS.KITCHEN);
    await saveTemplate(actor, "CANCEL", TEMPLATE_DEFAULTS.CANCEL);
  });
});

describe("API mẫu in", () => {
  it("xem danh sách, lưu, xem trước, in thử, khôi phục mặc định; thu ngân không có quyền", async () => {
    const list = await templatesRoute.GET(
      request("/api/admin/print-templates", { token: owner }),
      noParams,
    );
    expect(list.status).toBe(200);
    const body = (await list.json()) as { templates: { kind: string }[] };
    expect(body.templates.map((t) => t.kind)).toEqual([
      "RECEIPT",
      "PROVISIONAL",
      "KITCHEN",
      "CANCEL",
      "SHIFT",
    ]);

    const denied = await templatesRoute.GET(
      request("/api/admin/print-templates", { token: cashier }),
      noParams,
    );
    expect(denied.status).toBe(403);

    const put = await templateRoute.PUT(
      request("/api/admin/print-templates/PROVISIONAL", {
        token: owner,
        method: "PUT",
        body: { options: { footer: "Wifi: Quan" } },
      }),
      params({ kind: "PROVISIONAL" }),
    );
    expect(put.status).toBe(200);
    expect(((await put.json()) as { options: { footer: string } }).options.footer).toBe(
      "Wifi: Quan",
    );

    const bad = await templateRoute.PUT(
      request("/api/admin/print-templates/XYZ", {
        token: owner,
        method: "PUT",
        body: { options: {} },
      }),
      params({ kind: "XYZ" }),
    );
    expect(bad.status).toBe(404);

    const preview = await previewRoute.POST(
      request("/api/admin/print-templates/RECEIPT/preview", {
        token: owner,
        body: { options: { showTaxTable: false }, paperWidth: 58 },
      }),
      params({ kind: "RECEIPT" }),
    );
    expect(preview.status).toBe(200);
    const img = (await preview.json()) as { image: string; width: number; height: number };
    expect(img.image).toMatch(/^data:image\/png;base64,/);
    expect(img.width).toBe(384);

    const test = await testRoute.POST(
      request("/api/admin/print-templates/SHIFT/test", {
        token: owner,
        body: { printerId: ids.printer, options: {} },
      }),
      params({ kind: "SHIFT" }),
    );
    expect(test.status).toBe(200);
    const { jobId } = (await test.json()) as { jobId: string };
    const job = await prisma.outboxJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(job.label).toContain("In thử mẫu phiếu bàn giao ca");

    const reset = await resetRoute.POST(
      request("/api/admin/print-templates/PROVISIONAL/reset", { token: owner, body: {} }),
      params({ kind: "PROVISIONAL" }),
    );
    expect(((await reset.json()) as { options: { footer: string } }).options.footer).toBe("");
  });
});
