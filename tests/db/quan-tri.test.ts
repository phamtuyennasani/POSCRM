import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PassThrough } from "node:stream";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/db";
import { login } from "@/modules/auth/login";
import { findSession } from "@/modules/auth/session";
import { P } from "@/modules/auth/permissions";
import { actorOf, verifyApprover } from "@/server/auth";
import { createUser, type UserInput } from "@/modules/users/users";
import { createRole } from "@/modules/users/roles";
import { ensurePaymentMethods } from "@/modules/payments/methods";
import { MENU_COLUMNS } from "@/modules/menu/excel";
import { writeExport } from "@/modules/system/export-all";
import { getInvoice, listInvoices } from "@/modules/reports/invoices";
import { shiftReport } from "@/modules/reports/sales";
import { listShifts } from "@/modules/shifts/shifts";
import * as invoicesRoute from "@/app/api/invoices/route";
import * as shiftsRoute from "@/app/api/shifts/route";
import * as shiftReportRoute from "@/app/api/reports/shift/[id]/route";
import * as invoiceRoute from "@/app/api/invoices/[id]/route";
import * as dayRoute from "@/app/api/reports/day/route";
import * as dashboardRoute from "@/app/api/reports/dashboard/route";
import * as exportRoute from "@/app/api/admin/export/route";
import { ensureSeed, loginAs, noParams, params, request } from "./helpers";

// 1B.6 quản trị (KE-HOACH 5.6, 5.9): T1B.22 giờ được đăng nhập, T1B.23 chỉ xem của chính mình,
// T1B.24 xuất toàn bộ dữ liệu; kèm sao chép vai trò.

let actor: ReturnType<typeof actorOf>;
let ownerToken: string;
let branchId: string;
const role: Record<string, string> = {};
const OLD = "2026-10-01";
const OTHER = "2026-10-03";
/** Giờ Việt Nam (UTC+7) → Date. */
const vn = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+07:00`);
const pad = (n: number) => String(n).padStart(2, "0");
/** "HH:mm" giờ Việt Nam lệch so với bây giờ. */
function vnHHMM(offsetMinutes: number) {
  const d = new Date(Date.now() + offsetMinutes * 60_000 + 7 * 3600_000);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
const inside = () => ({ loginFrom: vnHHMM(-60), loginTo: vnHHMM(60) });
const outside = () => ({ loginFrom: vnHHMM(120), loginTo: vnHHMM(180) });

function input(over: Partial<UserInput> & { username: string; roleId: string }): UserInput {
  return {
    displayName: over.username.toUpperCase(),
    loginMethod: "PIN",
    secret: "4821",
    loginFrom: null,
    loginTo: null,
    ownDataOnly: false,
    ...over,
  };
}

beforeAll(async () => {
  await ensureSeed();
  ownerToken = await loginAs("minh", "chuquan123");
  const s = (await findSession(ownerToken))!;
  branchId = s.branchId;
  actor = actorOf(s, { deviceName: null, ip: null, userAgent: null, token: null });
  for (const r of await prisma.role.findMany({ where: { branchId, code: { not: null } } }))
    role[r.code!] = r.id;
});

afterAll(async () => {
  await prisma.user.updateMany({
    where: { username: "minh" },
    data: { loginFrom: null, loginTo: null, ownDataOnly: false },
  });
});

describe("T1B.22 giờ được đăng nhập", () => {
  it("ngoài giờ không đăng nhập được, trong giờ thì được; có ghi nhật ký", async () => {
    const u = await createUser(
      actor,
      input({ username: "bt.toi", roleId: role.CASHIER, ...outside() }),
    );
    await expect(login({ userId: u.id, secret: "4821" })).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: expect.stringContaining("chỉ được đăng nhập từ"),
    });
    const logs = await prisma.auditLog.findMany({
      where: { entityId: u.id, action: "auth.outside_hours" },
    });
    expect(logs.length).toBe(1);
    await prisma.user.update({ where: { id: u.id }, data: inside() });
    const ok = await login({ userId: u.id, secret: "4821" });
    expect((await findSession(ok.token))?.displayName).toBe("BT.TOI");
  });

  it("sai mã vẫn báo sai mã chứ không báo ngoài giờ", async () => {
    const u = await prisma.user.findUniqueOrThrow({ where: { username: "bt.toi" } });
    await prisma.user.update({ where: { id: u.id }, data: outside() });
    await expect(login({ userId: u.id, secret: "0000" })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    await prisma.user.update({ where: { id: u.id }, data: { failedAttempts: 0 } });
  });

  it("đang đăng nhập mà hết giờ thì phiên kết thúc ở thao tác kế tiếp", async () => {
    const u = await prisma.user.findUniqueOrThrow({ where: { username: "bt.toi" } });
    await prisma.user.update({ where: { id: u.id }, data: inside() });
    const { token, session } = await login({ userId: u.id, secret: "4821" });
    expect(await findSession(token)).not.toBeNull();
    await prisma.user.update({ where: { id: u.id }, data: outside() });
    expect(await findSession(token)).toBeNull();
    const s = await prisma.session.findUniqueOrThrow({ where: { id: session.id } });
    expect(s.revokedAt).not.toBeNull();
    const log = await prisma.auditLog.findFirst({
      where: { entityId: u.id, action: "auth.logout" },
      orderBy: { createdAt: "desc" },
    });
    expect(log?.reason).toMatch(/^Hết giờ được đăng nhập/);
    // Quay lại trong giờ cũng không tự vào lại bằng phiên cũ
    await prisma.user.update({ where: { id: u.id }, data: inside() });
    expect(await findSession(token)).toBeNull();
  });

  it("ngoài giờ thì mã PIN không dùng để duyệt được", async () => {
    const m = await createUser(
      actor,
      input({ username: "bt.ql", roleId: role.MANAGER, secret: "5931", ...outside() }),
    );
    await expect(
      verifyApprover(branchId, P.VOID_DISCOUNT, { userId: m.id, pin: "5931" }),
    ).rejects.toMatchObject({ message: expect.stringContaining("không dùng để duyệt") });
    await prisma.user.update({ where: { id: m.id }, data: inside() });
    await expect(
      verifyApprover(branchId, P.VOID_DISCOUNT, { userId: m.id, pin: "5931" }),
    ).resolves.toMatchObject({ id: m.id });
  });

  it("chủ quán không bị giới hạn giờ", async () => {
    await prisma.user.update({ where: { username: "minh" }, data: outside() });
    const token = await loginAs("minh", "chuquan123");
    expect((await findSession(token))?.roleCode).toBe("OWNER");
    expect(await findSession(ownerToken)).not.toBeNull();
    await prisma.user.update({
      where: { username: "minh" },
      data: { loginFrom: null, loginTo: null },
    });
  });

  it("phải nhập đủ hai giờ, hai giờ phải khác nhau", async () => {
    await expect(
      createUser(actor, input({ username: "bt.thieu", roleId: role.CASHIER, loginFrom: "16:00" })),
    ).rejects.toMatchObject({ message: expect.stringContaining("Nhập đủ giờ bắt đầu") });
    await expect(
      createUser(
        actor,
        input({ username: "bt.trung", roleId: role.CASHIER, loginFrom: "16:00", loginTo: "16:00" }),
      ),
    ).rejects.toMatchObject({ message: expect.stringContaining("phải khác nhau") });
  });

  it("sao chép vai trò: cùng bộ quyền, không chép người dùng", async () => {
    const copy = await createRole(actor, "Thu ngân ca tối", role.CASHIER);
    const perms = async (id: string) =>
      (await prisma.rolePermission.findMany({ where: { roleId: id } }))
        .map((p) => `${p.permission}:${p.scope}`)
        .sort();
    expect(await perms(copy.id)).toEqual(await perms(role.CASHIER));
    expect(await prisma.userBranchRole.count({ where: { roleId: copy.id } })).toBe(0);
    const log = await prisma.auditLog.findFirst({ where: { entityId: copy.id } });
    expect(log?.action).toBe("role.copy");
  });

  it("không sao chép vai trò Phục vụ: mỗi chi nhánh một vai trò, không chia theo tầng", async () => {
    await expect(createRole(actor, "Phục vụ tầng 2", role.WAITER)).rejects.toMatchObject({
      code: "RULE_VIOLATION",
    });
    expect(await prisma.role.count({ where: { name: "Phục vụ tầng 2" } })).toBe(0);
  });
});

// Dữ liệu ngày 01/10/2026: ca của quản lý "bt.xem", ca của chủ quán, đơn trong từng ca.
const seeded: { orders: Record<string, string>; shifts: Record<string, string> } = {
  orders: {},
  shifts: {},
};

async function seedOldDay(mgrId: string, ownerId: string) {
  const sMgr = await prisma.shift.create({
    data: {
      branchId,
      code: "CA-BT-1",
      businessDay: OLD,
      dayIndex: 1,
      status: "CLOSED",
      openedBy: mgrId,
      openedAt: vn(OLD, "16:00"),
      openingCash: 500_000,
      closedBy: mgrId,
      closedAt: vn(OLD, "20:30"),
    },
  });
  const sOwner = await prisma.shift.create({
    data: {
      branchId,
      code: "CA-BT-2",
      businessDay: OLD,
      dayIndex: 2,
      status: "CLOSED",
      openedBy: ownerId,
      openedAt: vn(OLD, "20:30"),
      openingCash: 500_000,
      closedBy: ownerId,
      closedAt: vn(OLD, "23:30"),
    },
  });
  seeded.shifts = { mgr: sMgr.id, owner: sOwner.id };
  const done = (code: string, shiftId: string, hhmm: string, total: number, day = OLD) =>
    prisma.order.create({
      data: {
        branchId,
        code,
        type: "TAKEAWAY",
        status: "COMPLETED",
        paymentStatus: "PAID",
        businessDay: day,
        openedAt: vn(day, hhmm),
        completedAt: vn(day, hhmm),
        shiftId,
        itemsTotal: total,
        total,
        paidTotal: total,
      },
    });
  const a = await done("BT-A", sMgr.id, "19:00", 150_000);
  const b = await done("BT-B", sOwner.id, "21:00", 90_000);
  const c = await prisma.order.create({
    data: {
      branchId,
      code: "BT-C",
      status: "CANCELLED",
      businessDay: OLD,
      openedAt: vn(OLD, "18:00"),
      cancelledAt: vn(OLD, "18:30"),
      cancelReason: "Khách bỏ về",
      cancelledBy: ownerId,
    },
  });
  const d = await done("BT-D", sOwner.id, "12:00", 70_000, OTHER);
  await prisma.orderItem.create({
    data: {
      orderId: a.id,
      name: "BT bò lúc lắc",
      unitPrice: 150_000,
      quantity: 1,
      amount: 150_000,
      status: "SERVED",
    },
  });
  const cash = (await ensurePaymentMethods(branchId)).find((m) => m.kind === "CASH")!;
  await prisma.payment.create({
    data: {
      branchId,
      orderId: a.id,
      methodId: cash.id,
      kind: "CASH",
      methodName: "Tiền mặt",
      amount: 150_000,
      businessDay: OLD,
      shiftId: sMgr.id,
      createdBy: mgrId,
      createdAt: vn(OLD, "19:00"),
    },
  });
  seeded.orders = { a: a.id, b: b.id, c: c.id, d: d.id };
}

describe("T1B.23 chỉ xem giao dịch và báo cáo của chính mình", () => {
  let mgrToken: string;

  beforeAll(async () => {
    const mgr = await createUser(
      actor,
      input({ username: "bt.xem", roleId: role.MANAGER, secret: "6142", ownDataOnly: true }),
    );
    await seedOldDay(mgr.id, actor.userId!);
    mgrToken = (await login({ userId: mgr.id, secret: "6142" })).token;
  });

  it("Quản lý duyệt tại POS, không có quyền báo cáo quản trị", async () => {
    const s = (await findSession(mgrToken))!;
    expect(s.roleCode).toBe("MANAGER");
    expect(s.grants[P.REPORT]).toBeUndefined();
    // Các quyền khác của vai trò giữ nguyên
    expect(s.grants[P.VOID_DISCOUNT]).toBe("ALL");
  });

  it("chỉ Admin vào sổ ca và hóa đơn, bộ lọc theo người vẫn đúng", async () => {
    const q = `from=${OLD}&to=${OLD}`;
    const mine = await shiftsRoute.GET(request(`/api/shifts?${q}`, { token: mgrToken }), noParams);
    expect(mine.status).toBe(403);
    const onlyUser = (await findSession(mgrToken))!.userId;
    expect((await listShifts(branchId, { from: OLD, to: OLD, onlyUser })).map((s) => s.id)).toEqual(
      [seeded.shifts.mgr],
    );
    const all = await shiftsRoute.GET(request(`/api/shifts?${q}`, { token: ownerToken }), noParams);
    expect((await all.json()).shifts.length).toBe(2);

    const inv = await invoicesRoute.GET(
      request(`/api/invoices?${q}`, { token: mgrToken }),
      noParams,
    );
    expect(inv.status).toBe(403);
    const body = await listInvoices(branchId, { from: OLD, to: OLD }, { onlyUser });
    expect(body.rows.map((r: { code: string }) => r.code)).toEqual(["BT-A"]);
    expect(body.summary.revenue).toBe(150_000);
    const allInv = await invoicesRoute.GET(
      request(`/api/invoices?${q}`, { token: ownerToken }),
      noParams,
    );
    expect((await allInv.json()).summary.revenue).toBe(240_000);
  });

  it("Quản lý không đọc được lịch sử ca và hóa đơn qua API quản trị", async () => {
    const invoice = (id: string) =>
      invoiceRoute.GET(request("/api/invoices/" + id, { token: mgrToken }), params({ id }));
    const shift = (id: string) =>
      shiftReportRoute.GET(
        request("/api/reports/shift/" + id, { token: mgrToken }),
        params({ id }),
      );
    for (const id of [seeded.orders.a, seeded.orders.b])
      expect((await invoice(id)).status).toBe(403);
    for (const id of [seeded.shifts.mgr, seeded.shifts.owner])
      expect((await shift(id)).status).toBe(403);
    const onlyUser = (await findSession(mgrToken))!.userId;
    expect((await getInvoice(branchId, seeded.orders.a, onlyUser)).order.id).toBe(seeded.orders.a);
    await expect(getInvoice(branchId, seeded.orders.b, onlyUser)).rejects.toMatchObject({
      status: 404,
    });
    expect((await shiftReport(branchId, seeded.shifts.mgr, onlyUser)).kind).toBe("shift");
    await expect(shiftReport(branchId, seeded.shifts.owner, onlyUser)).rejects.toMatchObject({
      status: 404,
    });
  });

  it("không xem báo cáo cả ngày, Tổng quan", async () => {
    const day = await dayRoute.GET(
      request(`/api/reports/day?day=${OLD}`, { token: mgrToken }),
      noParams,
    );
    expect(day.status).toBe(403);
    const dash = await dashboardRoute.GET(
      request("/api/reports/dashboard", { token: mgrToken }),
      noParams,
    );
    expect(dash.status).toBe(403);
  });

  it("không cấp thêm quyền; chủ quán bật cũng vẫn xem tất cả", async () => {
    const w = await createUser(
      actor,
      input({ username: "bt.pv", roleId: role.WAITER, secret: "7253", ownDataOnly: true }),
    );
    const t = (await login({ userId: w.id, secret: "7253", client: "app" })).token;
    expect((await findSession(t))!.grants[P.REPORT]).toBeUndefined();

    await prisma.user.update({ where: { username: "minh" }, data: { ownDataOnly: true } });
    expect((await findSession(ownerToken))!.grants[P.REPORT]).toBe("ALL");
    await prisma.user.update({ where: { username: "minh" }, data: { ownDataOnly: false } });
  });

  it("tắt giới hạn cá nhân không mở quyền quản trị cho Quản lý", async () => {
    await prisma.user.update({ where: { username: "bt.xem" }, data: { ownDataOnly: false } });
    expect((await findSession(mgrToken))!.grants[P.REPORT]).toBeUndefined();
    await prisma.user.update({ where: { username: "bt.xem" }, data: { ownDataOnly: true } });
  });
});

async function exportBook(range: { from?: string; to?: string }) {
  const out = new PassThrough();
  const chunks: Buffer[] = [];
  out.on("data", (c: Buffer) => chunks.push(c));
  const ended = new Promise((r) => out.on("end", r));
  const summary = await writeExport(out, branchId, range, { by: "Minh" });
  await ended;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.concat(chunks) as unknown as ArrayBuffer);
  return { wb, summary };
}

/** Các dòng (bỏ dòng tiêu đề) của một trang, dạng đối tượng theo tên cột. */
function rowsOf(wb: ExcelJS.Workbook, name: string) {
  const ws = wb.getWorksheet(name)!;
  const head = (ws.getRow(1).values as unknown[]).slice(1).map(String);
  const out: Record<string, unknown>[] = [];
  ws.eachRow((r, n) => {
    if (n === 1) return;
    const v = (r.values as unknown[]).slice(1);
    out.push(Object.fromEntries(head.map((h, i) => [h, v[i] ?? null])));
  });
  return out;
}

describe("T1B.24 xuất toàn bộ dữ liệu", () => {
  it("đủ các trang; theo khoảng ngày thì khớp đơn và tiền của ngày đó", async () => {
    const { wb, summary } = await exportBook({ from: OLD, to: OLD });
    const names = wb.worksheets.map((w) => w.name);
    for (const n of [
      "Thông tin",
      "Thực đơn",
      "Combo",
      "Topping",
      "Khu chế biến",
      "Bàn",
      "Hình thức thanh toán",
      "Thu khác",
      "Kênh bán",
      "Bảng giá",
      "Lý do",
      "Khách hàng",
      "Người dùng",
      "Vai trò, quyền",
      "Cài đặt",
      "Đơn hàng",
      "Món trong đơn",
      "Thu khác trong đơn",
      "Thanh toán",
      "Ca",
      "Phiếu thu chi",
      "Phiếu hoàn tiền",
      "Phải nhận từ app",
      "Nhận tiền từ app",
      "Hóa đơn điện tử",
      "Nhật ký thao tác",
    ])
      expect(names).toContain(n);
    expect(summary.sheets.find((s) => s.name === "Đơn hàng")?.rows).toBe(3);

    const orders = rowsOf(wb, "Đơn hàng");
    expect(orders.map((o) => o["Mã đơn"]).sort()).toEqual(["BT-A", "BT-B", "BT-C"]);
    const sum = orders
      .filter((o) => o["Trạng thái"] === "Hoàn tất")
      .reduce((s, o) => s + Number(o["Tổng"]), 0);
    expect(sum).toBe(240_000);
    expect(orders.find((o) => o["Mã đơn"] === "BT-C")?.["Lý do hủy"]).toBe("Khách bỏ về");
    // Giờ ghi theo giờ Việt Nam: 19:00 tối 01/10
    const at = orders.find((o) => o["Mã đơn"] === "BT-A")?.["Thu đủ lúc"] as Date;
    expect(at.toISOString()).toBe("2026-10-01T19:00:00.000Z");

    expect(rowsOf(wb, "Món trong đơn").map((i) => i["Món"])).toEqual(["BT bò lúc lắc"]);
    const pays = rowsOf(wb, "Thanh toán");
    expect(pays).toHaveLength(1);
    expect(pays[0]["Số tiền"]).toBe(150_000);
    expect(pays[0]["Người thu"]).toBe("BT.XEM");
    expect(rowsOf(wb, "Ca").map((s) => s["Mã ca"])).toEqual(["CA-BT-1", "CA-BT-2"]);

    // Trang Thực đơn cùng cột với file nhập thực đơn
    const menuHead = (wb.getWorksheet("Thực đơn")!.getRow(1).values as unknown[]).slice(1);
    expect(menuHead).toEqual(MENU_COLUMNS.map((c) => c.header));
  });

  it("toàn bộ: đủ mọi đơn; không có mã PIN, mật khẩu", async () => {
    const { wb } = await exportBook({});
    expect(rowsOf(wb, "Đơn hàng").length).toBe(await prisma.order.count({ where: { branchId } }));
    const users = rowsOf(wb, "Người dùng");
    expect(users.find((u) => u["Tên đăng nhập"] === "bt.toi")?.["Giờ được vào"]).toMatch(
      /^\d{2}:\d{2}–\d{2}:\d{2}$/,
    );
    const secrets = (
      await prisma.user.findMany({ select: { pinHash: true, passwordHash: true } })
    ).flatMap((u) => [u.pinHash, u.passwordHash].filter((x): x is string => !!x));
    expect(secrets.length).toBeGreaterThan(0);
    const texts: string[] = [];
    wb.eachSheet((ws) => ws.eachRow((r) => r.eachCell((c) => texts.push(String(c.text ?? "")))));
    for (const s of secrets) expect(texts).not.toContain(s);
    expect(texts.some((t) => /^\$(argon2|2[aby]\$|scrypt)/.test(t))).toBe(false);
  });

  it("API: chủ quán tải được và có ghi nhật ký; quản lý không có quyền bị chặn", async () => {
    const res = await exportRoute.GET(
      request(`/api/admin/export?from=${OLD}&to=${OLD}`, { token: ownerToken }),
      noParams,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("spreadsheetml");
    expect(res.headers.get("content-disposition")).toContain(`du-lieu-${OLD}-den-${OLD}.xlsx`);
    const buf = Buffer.from(await res.arrayBuffer());
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    expect(rowsOf(wb, "Đơn hàng")).toHaveLength(3);
    const log = await prisma.auditLog.findFirst({
      where: { action: "data.export", entityType: "export" },
      orderBy: { createdAt: "desc" },
    });
    expect(log?.after).toMatchObject({ pham_vi: "01/10/2026 đến 01/10/2026" });

    const mgrToken = (
      await login({
        userId: (await prisma.user.findUniqueOrThrow({ where: { username: "bt.ql" } })).id,
        secret: "5931",
      })
    ).token;
    const denied = await exportRoute.GET(
      request("/api/admin/export", { token: mgrToken }),
      noParams,
    );
    expect(denied.status).toBe(403);
    const bad = await exportRoute.GET(
      request(`/api/admin/export?from=${OTHER}&to=${OLD}`, { token: ownerToken }),
      noParams,
    );
    expect(bad.status).toBe(400);
  });
});
