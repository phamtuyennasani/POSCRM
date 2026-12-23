import { afterAll, beforeAll, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/db";
import { newId } from "@/lib/id";
import { ALL_BRANCHES, BRANCH_HEADER } from "@/lib/branch-scope";
import { reconReport } from "@/modules/app-orders/receivables";
import type { ReconLines, ReconReport } from "@/modules/app-orders/shared";
import { DEFAULT_ROLES, type Scope } from "@/modules/auth/permissions";
import { createSession } from "@/modules/auth/session";
import { einvoiceCounts } from "@/modules/einvoice/admin";
import { ensurePaymentMethods } from "@/modules/payments/methods";
import { listRefunds } from "@/modules/refunds/refunds";
import type { RefundList } from "@/modules/refunds/shared";
import { closedOrderIn, listInvoices } from "@/modules/reports/invoices";
import type { InvoiceList } from "@/modules/reports/shared";
import { getSettings, updateSettings } from "@/modules/settings/settings";
import { GET as invoiceList } from "@/app/api/invoices/route";
import { GET as invoiceDetail } from "@/app/api/invoices/[id]/route";
import { GET as refundList, POST as createRefund } from "@/app/api/refunds/route";
import { POST as reprintRefund } from "@/app/api/refunds/[id]/print/route";
import { GET as shiftList } from "@/app/api/shifts/route";
import { GET as shiftDetail } from "@/app/api/shifts/[id]/route";
import { GET as einvoiceList } from "@/app/api/einvoices/route";
import {
  GET as readEInvoiceSettings,
  PUT as saveEInvoiceSettings,
} from "@/app/api/einvoices/settings/route";
import { POST as reissue } from "@/app/api/einvoices/reissue/route";
import { GET as recon } from "@/app/api/app-orders/route";
import { GET as reconLines } from "@/app/api/app-orders/lines/route";
import { POST as receive } from "@/app/api/app-orders/receipts/route";
import { POST as voidReceipt } from "@/app/api/app-orders/receipts/[id]/void/route";
import { GET as auditList } from "@/app/api/admin/audit/route";
import {
  ensureOpenShift,
  ensureSeed,
  noParams,
  paidOrderWithEInvoice,
  params,
  request,
} from "./helpers";

// Hóa đơn, ca, phiếu hoàn tiền, hóa đơn điện tử, đối soát app, nhật ký ở trang Quản lý xem gộp mọi chi nhánh
// (quyết định 146): bảng gộp bằng tổng các nơi, không lẫn chi nhánh của người khác; lệnh ghi phải chọn một nơi;
// thao tác trên một dòng thì làm ở chi nhánh của dòng đó.
//
// Bài dùng chủ quán riêng với các chi nhánh riêng và không ghi gì vào chi nhánh mẫu: bài khác tạo thêm chi nhánh
// cho "minh", mở ca hay bán hàng ở chi nhánh mẫu thì các con số ở đây vẫn không đổi, chạy trước hay sau đều được.

const HOME_NAME = "Xem Hóa Đơn A Nhà";
const LAKE_NAME = "Xem Hóa Đơn B Hồ";
const OWNER_NAME = "Chủ Hóa Đơn";
/** Chữ riêng trong các dòng nhật ký bài tự ghi, để lọc ra đúng dòng của bài. */
const LOG = "XHD-NK";
const D = "2026-11-10";
const NEXT = "2026-11-11";
const vn = (day: string, time: string) => new Date(`${day}T${time}:00+07:00`);

let home: string, lake: string, stranger: string, owner: string, token: string;
/** Phiên của một thu ngân ở chi nhánh nhà: không phải chủ quán nên không được xem gộp. */
let cashierToken: string;
/** Hóa đơn điện tử của từng đơn bán sẵn: h là chi nhánh nhà, l là chi nhánh hồ, s là quán của người khác. */
const sale: Record<"h1" | "h2" | "l1" | "l2" | "s1", { id: string; orderId: string }> = {} as never;
const app: Record<"home" | "lake", { channel: string; lines: string[] }> = {} as never;

const actor = (branchId: string) => ({
  branchId,
  userId: owner,
  userName: OWNER_NAME,
  roleCode: "OWNER",
});
/** Yêu cầu của chủ quán; `at` là chi nhánh của dòng đang bấm, "all" là trang đang xem tất cả. */
const as = (at: string, body?: unknown, method?: string) => ({
  token,
  method,
  body,
  headers: { [BRANCH_HEADER]: at },
});
const json = async <T>(res: Response) => {
  expect(res.status).toBe(200);
  return (await res.json()) as T;
};
const message = async (res: Response) => (await res.json()).error.message as string;

async function sheet(res: Response, name: string) {
  expect(res.status).toBe(200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await res.arrayBuffer());
  const ws = wb.getWorksheet(name)!;
  const header = (ws.getRow(1).values as unknown[]).slice(1).map(String);
  const rows: Record<string, string>[] = [];
  ws.eachRow((r, n) => {
    if (n > 1) rows.push(Object.fromEntries(header.map((h, i) => [h, r.getCell(i + 1).text])));
  });
  return { header, rows };
}

/** Một đơn app đã thu đủ kèm dòng phải nhận, dựng thẳng vào cơ sở dữ liệu. */
async function appSale(branchId: string, channelId: string, code: string, amount: number) {
  const order = await prisma.order.create({
    data: {
      branchId,
      code,
      type: "DELIVERY",
      status: "COMPLETED",
      paymentStatus: "PAID",
      businessDay: D,
      completedAt: vn(D, "19:00"),
      channelId,
      channelName: "GrabFood",
      appOrderCode: "GF-" + code,
      commissionBp: 2000,
      total: amount,
      paidTotal: amount,
    },
  });
  const line = await prisma.appReceivable.create({
    data: {
      branchId,
      channelId,
      orderId: order.id,
      businessDay: D,
      amount,
      commission: amount / 5,
      fee: 0,
      net: (amount * 4) / 5,
    },
  });
  return line.id;
}

/** Chi nhánh mới với đủ vai trò mặc định; trả về mã chi nhánh và mã của từng vai trò ở đó. */
async function newBranch(code: string, name: string) {
  const branch = await prisma.branch.create({ data: { code, name } });
  const roles: Record<string, string> = {};
  for (const [roleCode, def] of Object.entries(DEFAULT_ROLES)) {
    const role = await prisma.role.create({
      data: {
        branchId: branch.id,
        code: roleCode,
        name: def.name,
        isSystem: roleCode === "OWNER",
        permissions: {
          create: Object.entries(def.grants).map(([permission, scope]) => ({
            permission,
            scope: scope as Scope,
          })),
        },
      },
    });
    roles[roleCode] = role.id;
  }
  return { id: branch.id, roles };
}

beforeAll(async () => {
  await ensureSeed();
  const person = async (username: string, displayName: string) =>
    (await prisma.user.create({ data: { username, displayName } })).id;
  const works = (userId: string, branchId: string, roleId: string) =>
    prisma.userBranchRole.create({ data: { userId, branchId, roleId } });
  owner = await person("chu.xemhoadon", OWNER_NAME);
  const cashier = await person("thu.xemhoadon", "Thu Hóa Đơn");
  const [a, b] = [await newBranch("XHDA", HOME_NAME), await newBranch("XHDB", LAKE_NAME)];
  [home, lake] = [a.id, b.id];
  stranger = (await prisma.branch.create({ data: { code: "XHDX", name: "Quán người khác" } })).id;
  await works(owner, home, a.roles.OWNER);
  await works(owner, lake, b.roles.OWNER);
  await works(cashier, home, a.roles.CASHIER);
  token = (await createSession({ branchId: home, userId: owner, hours: 1 })).token;
  cashierToken = (await createSession({ branchId: home, userId: cashier, hours: 1 })).token;
  // Chi nhánh hồ đóng cửa muộn nên cắt ngày lúc 6 giờ sáng, chi nhánh nhà giữ 4 giờ
  await updateSettings(actor(lake), { "day.cutoff": "06:00" });

  sale.h1 = await paidOrderWithEInvoice(home, "XT-H1", { completedAt: vn(D, "12:00") });
  // 5 giờ sáng hôm sau: chi nhánh nhà đã sang ngày mới, chi nhánh hồ vẫn tính vào ngày hôm trước
  sale.h2 = await paidOrderWithEInvoice(home, "XT-H2", { completedAt: vn(NEXT, "05:00") });
  sale.l1 = await paidOrderWithEInvoice(lake, "XT-L1", { completedAt: vn(D, "13:00") });
  sale.l2 = await paidOrderWithEInvoice(lake, "XT-L2", { completedAt: vn(NEXT, "05:00") });
  sale.s1 = await paidOrderWithEInvoice(stranger, "XT-S1", { completedAt: vn(D, "12:00") });

  for (const [key, branchId, amounts] of [
    ["home", home, [100_000]],
    ["lake", lake, [200_000, 300_000]],
  ] as const) {
    const channel = await prisma.salesChannel.create({
      data: { branchId, kind: "APP", name: "GrabFood", commissionBp: 2000 },
    });
    const lines = [];
    for (const [i, amount] of amounts.entries())
      lines.push(await appSale(branchId, channel.id, `DA-${key}-${i}`, amount));
    app[key] = { channel: channel.id, lines };
  }
  const other = await prisma.salesChannel.create({
    data: { branchId: stranger, kind: "APP", name: "GrabFood", commissionBp: 2000 },
  });
  await appSale(stranger, other.id, "DA-LA", 900_000);
  // Nhật ký của bài: ghi xen kẽ hai nơi để bảng gộp phải trộn lại theo thời gian
  for (const [n, branchId] of [home, lake, home, lake, lake, stranger].entries())
    await prisma.auditLog.create({
      data: {
        branchId,
        userId: owner,
        userName: OWNER_NAME,
        action: "order.cancel",
        entityLabel: `${LOG} việc ${n + 1}`,
      },
    });
});

// Việc in và việc phát hành hóa đơn điện tử bài này xếp vào hàng đợi không ai chạy. Dọn đi để bài chạy sau gọi
// processOnce không phải lấy việc của bài này trước việc của nó.
afterAll(async () => {
  const mine = [home, lake, stranger].filter(Boolean);
  if (mine.length) await prisma.outboxJob.deleteMany({ where: { branchId: { in: mine } } });
});

it("Hóa đơn: xem tất cả bằng tổng các chi nhánh, mỗi nơi theo giờ cắt ngày của mình", async () => {
  const url = `/api/invoices?from=${D}&to=${D}&q=XT-`;
  const list = async (at: string, more = "") =>
    json<InvoiceList>(await invoiceList(request(url + more, as(at)), noParams));
  const [all, atHome, atLake] = [await list(ALL_BRANCHES), await list(home), await list(lake)];
  expect(atHome.rows.map((r) => r.code)).toEqual(["XT-H1"]);
  expect(atLake.rows.map((r) => r.code)).toEqual(["XT-L2", "XT-L1"]);
  // Mới nhất trước trên cả hai nơi, mỗi dòng ghi chi nhánh và ngày bán hàng theo nơi đó
  expect(all.rows.map((r) => [r.code, r.branchId, r.businessDay])).toEqual([
    ["XT-L2", lake, D],
    ["XT-L1", lake, D],
    ["XT-H1", home, D],
  ]);
  expect(all.total).toBe(3);
  for (const key of ["receipts", "revenue", "cancelled", "merged", "einvoicePending"] as const)
    expect(all.summary[key]).toBe(atHome.summary[key] + atLake.summary[key]);
  // API của một chi nhánh vẫn đúng bằng hàm của một chi nhánh
  expect(atLake.summary).toEqual((await listInvoices(lake, { from: D, to: D, q: "XT-" })).summary);
  expect(all.summary).toMatchObject({ receipts: 3, revenue: 3 * 360_000, einvoicePending: 3 });

  // Lật trang chạy trên bảng đã gộp
  const first = await list(ALL_BRANCHES, "&limit=2");
  const second = await list(ALL_BRANCHES, "&limit=2&offset=2");
  expect(first.total).toBe(3);
  expect([...first.rows, ...second.rows].map((r) => r.code)).toEqual(["XT-L2", "XT-L1", "XT-H1"]);

  // Bộ lọc theo người thu chạy trên mọi nơi đang xem
  expect((await list(ALL_BRANCHES, `&staffId=${newId()}`)).total).toBe(0);

  // Chi nhánh của người khác: không nằm trong bảng gộp, gọi thẳng cũng bị chặn
  const peek = await invoiceList(request(url, as(stranger)), noParams);
  expect(peek.status).toBe(403);

  // Excel theo đúng phạm vi đang xem, bảng gộp có thêm cột Chi nhánh
  const file = (at: string) => invoiceList(request(url + "&export=xlsx", as(at)), noParams);
  const merged = await sheet(await file(ALL_BRANCHES), "Hóa đơn");
  expect(merged.header).toContain("Chi nhánh");
  expect(merged.rows.map((r) => `${r["Mã"]} · ${r["Chi nhánh"]}`)).toEqual([
    "XT-L2 · " + LAKE_NAME,
    "XT-L1 · " + LAKE_NAME,
    "XT-H1 · " + HOME_NAME,
  ]);
  const one = await sheet(await file(lake), "Hóa đơn");
  expect(one.header).not.toContain("Chi nhánh");
  expect(one.rows.map((r) => r["Mã"])).toEqual(["XT-L2", "XT-L1"]);
  // Nhật ký xuất file ghi ở từng chi nhánh có trong file
  const exports = async (branchId: string) =>
    (
      await prisma.auditLog.findMany({
        where: { branchId, action: "data.export", entityType: "orders" },
        select: { entityLabel: true },
      })
    ).map((e) => e.entityLabel);
  expect(await exports(home)).toEqual(["Danh sách hóa đơn (1 dòng)"]);
  expect(await exports(lake)).toEqual(["Danh sách hóa đơn (2 dòng)", "Danh sách hóa đơn (2 dòng)"]);
  expect(await exports(stranger)).toEqual([]);
});

it("Hóa đơn: mở, hoàn tiền một dòng của bảng gộp là làm ở chi nhánh của dòng đó", async () => {
  const detail = (at: string) =>
    invoiceDetail(
      request(`/api/invoices/${sale.l1.orderId}`, as(at)),
      params({ id: sale.l1.orderId }),
    );
  expect((await json<{ order: { code: string } }>(await detail(lake))).order.code).toBe("XT-L1");
  expect((await detail(home)).status).toBe(404);
  // Chi tiết là của một hóa đơn ở một nơi: xem tất cả mà không ghi chi nhánh của dòng thì từ chối
  expect((await detail(ALL_BRANCHES)).status).toBe(400);

  // Liên kết ?don= từ báo cáo: tìm ra chi nhánh của đơn, chỉ trong các nơi được phép
  expect(await closedOrderIn([home, lake], sale.l2.orderId)).toEqual({
    id: sale.l2.orderId,
    code: "XT-L2",
    day: D,
    branchId: lake,
  });
  expect(await closedOrderIn([home, lake], sale.s1.orderId)).toBeNull();

  await ensureOpenShift(actor(lake));
  const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId: sale.l1.orderId } });
  const cash = (await ensurePaymentMethods(lake)).find((m) => m.kind === "CASH")!;
  const refund = (at: string) =>
    createRefund(
      request(
        "/api/refunds",
        as(at, {
          orderId: sale.l1.orderId,
          lines: [{ id: item.id, quantity: 1 }],
          methodId: cash.id,
          reason: "Món lỗi, khách trả lại",
          print: false,
        }),
      ),
      noParams,
    );
  // Xem tất cả thì không ghi được: lệnh ghi phải thuộc một chi nhánh
  const blind = await refund(ALL_BRANCHES);
  expect(blind.status).toBe(400);
  expect(await message(blind)).toContain("Chọn chi nhánh");
  // Gửi nhầm chi nhánh khác thì không tìm thấy hóa đơn, không lập phiếu ở đâu cả
  expect((await refund(home)).status).toBe(404);
  expect(await prisma.refund.count({ where: { orderId: sale.l1.orderId } })).toBe(0);

  const shiftsAtHome = () => prisma.shift.count({ where: { branchId: home } });
  const before = await shiftsAtHome();
  const made = await json<{ id: string; amount: number }>(await refund(lake));
  expect(made.amount).toBe(180_000);
  const row = await prisma.refund.findUniqueOrThrow({
    where: { id: made.id },
    include: { shift: { select: { branchId: true } } },
  });
  expect(row).toMatchObject({ branchId: lake, shift: { branchId: lake } });
  expect(await shiftsAtHome()).toBe(before);

  // Danh sách hóa đơn gộp hiện phần đã hoàn của đúng dòng đó
  const invoices = await json<InvoiceList>(
    await invoiceList(
      request(`/api/invoices?from=${D}&to=${D}&q=XT-L1`, as(ALL_BRANCHES)),
      noParams,
    ),
  );
  expect(invoices.rows).toMatchObject([{ code: "XT-L1", branchId: lake, refunded: 180_000 }]);

  // Phiếu hoàn: bảng gộp bằng tổng các nơi, tỷ lệ tính trên doanh thu đã cộng
  const day = row.businessDay;
  const refunds = async (at: string) =>
    json<RefundList>(
      await refundList(request(`/api/refunds?from=${day}&to=${day}`, as(at)), noParams),
    );
  const [all, atHome, atLake] = [
    await refunds(ALL_BRANCHES),
    await refunds(home),
    await refunds(lake),
  ];
  expect(atHome.rows).toEqual([]);
  expect(all.rows).toMatchObject([{ id: made.id, branchId: lake, orderCode: "XT-L1" }]);
  for (const key of ["amount", "count", "revenue", "einvoicePending"] as const)
    expect(all.stats[key]).toBe(atHome.stats[key] + atLake.stats[key]);
  expect(atLake.stats).toEqual((await listRefunds(lake, { from: day, to: day })).stats);
  expect(all.stats).toMatchObject({ amount: 180_000, count: 1, einvoicePending: 1 });

  const file = await sheet(
    await refundList(
      request(`/api/refunds?from=${day}&to=${day}&export=xlsx`, as(ALL_BRANCHES)),
      noParams,
    ),
    "Phiếu hoàn tiền",
  );
  expect(file.rows).toMatchObject([{ "Hóa đơn gốc": "XT-L1", "Chi nhánh": LAKE_NAME }]);

  // In lại phiếu hoàn gửi nhầm chi nhánh khác thì không tìm thấy
  const reprint = await reprintRefund(
    request(`/api/refunds/${made.id}/print`, as(home, undefined, "POST")),
    params({ id: made.id }),
  );
  expect(reprint.status).toBe(404);
  expect((await prisma.refund.findUniqueOrThrow({ where: { id: made.id } })).printCount).toBe(0);
});

it("Ca: bảng gộp ca của mọi chi nhánh, xem một ca thì hỏi đúng chi nhánh của ca đó", async () => {
  await ensureOpenShift(actor(home));
  await ensureOpenShift(actor(lake));
  const strangerShift = await prisma.shift.create({
    data: {
      branchId: stranger,
      code: "CA-000001",
      businessDay: D,
      dayIndex: 1,
      openSlot: 1,
      openedBy: owner,
      openingCash: 0,
    },
  });
  type Shifts = { shifts: { id: string; branchId: string; openedAt: string }[] };
  const list = async (at: string) =>
    (await json<Shifts>(await shiftList(request("/api/shifts", as(at)), noParams))).shifts;
  const [all, atHome, atLake] = [await list(ALL_BRANCHES), await list(home), await list(lake)];
  expect(atHome.every((s) => s.branchId === home)).toBe(true);
  expect(atLake.every((s) => s.branchId === lake)).toBe(true);
  expect(atHome.length).toBeGreaterThan(0);
  expect(atLake.length).toBeGreaterThan(0);
  expect(all.map((s) => s.id).sort()).toEqual([...atHome, ...atLake].map((s) => s.id).sort());
  expect(all.map((s) => s.openedAt)).toEqual(
    all
      .map((s) => s.openedAt)
      .sort()
      .reverse(),
  );
  expect(all.map((s) => s.id)).not.toContain(strangerShift.id);

  const mine = atLake[0].id;
  const detail = (at: string) =>
    shiftDetail(request(`/api/shifts/${mine}`, as(at)), params({ id: mine }));
  expect((await detail(lake)).status).toBe(200);
  expect((await detail(home)).status).toBe(404);
  expect((await detail(ALL_BRANCHES)).status).toBe(400);
});

it("Hóa đơn điện tử: đếm và liệt kê gộp, cài đặt và phát hành lại là của từng chi nhánh", async () => {
  type List = {
    branches: { branchId: string; enabled: boolean }[];
    stats: Record<"issuedToday" | "waiting" | "failed" | "soon" | "overdue", number>;
    rows: { id: string; branchId: string; orderCode: string }[];
  };
  const list = async (at: string) =>
    json<List>(await einvoiceList(request("/api/einvoices?q=XT-", as(at)), noParams));
  const [all, atHome, atLake] = [await list(ALL_BRANCHES), await list(home), await list(lake)];
  expect(atHome.rows.map((r) => r.orderCode)).toEqual(["XT-H2", "XT-H1"]);
  expect(atLake.rows.map((r) => r.orderCode)).toEqual(["XT-L2", "XT-L1"]);
  // Mới nhất trước; hai đơn cùng giờ thì vẫn đủ cả hai, mỗi dòng ghi chi nhánh
  expect(all.rows.map((r) => r.orderCode).sort()).toEqual(["XT-H1", "XT-H2", "XT-L1", "XT-L2"]);
  expect(all.rows.at(-1)).toMatchObject({ orderCode: "XT-H1", branchId: home });
  expect(all.rows.find((r) => r.orderCode === "XT-L1")?.branchId).toBe(lake);
  for (const key of ["issuedToday", "waiting", "failed", "soon", "overdue"] as const)
    expect(all.stats[key]).toBe(atHome.stats[key] + atLake.stats[key]);
  expect(all.stats.waiting).toBe(
    (await einvoiceCounts(home)).waiting + (await einvoiceCounts(lake)).waiting,
  );
  expect(all.branches).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ branchId: home, enabled: false }),
      expect.objectContaining({ branchId: lake, enabled: false }),
    ]),
  );
  expect(all.branches).toHaveLength(2);

  // Cài đặt là của một chi nhánh: xem tất cả thì không đọc, không lưu được
  const settings = { mockMode: "success", deadline: "same-day", warnHours: 2, lookupPortal: "" };
  const save = (at: string) =>
    saveEInvoiceSettings(
      request("/api/einvoices/settings", as(at, { provider: "mock", ...settings }, "PUT")),
      noParams,
    );
  const read = await readEInvoiceSettings(
    request("/api/einvoices/settings", as(ALL_BRANCHES)),
    noParams,
  );
  expect(read.status).toBe(400);
  expect((await save(ALL_BRANCHES)).status).toBe(400);
  expect((await getSettings(lake))["einvoice.provider"]).toBe("off");
  expect((await save(lake)).status).toBe(200);
  expect((await getSettings(lake))["einvoice.provider"]).toBe("mock");
  expect((await getSettings(home))["einvoice.provider"]).toBe("off");
  expect((await list(ALL_BRANCHES)).branches).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ branchId: home, enabled: false }),
      expect.objectContaining({ branchId: lake, enabled: true }),
    ]),
  );

  // Phát hành lại gửi kèm chi nhánh của dòng; gửi nhầm nơi khác thì hóa đơn không bị đụng tới
  const again = (at: string, id: string) =>
    reissue(request("/api/einvoices/reissue", as(at, { ids: [id] })), noParams);
  await prisma.eInvoice.update({
    where: { id: sale.l2.id },
    data: { status: "FAILED", error: "Sai mã số thuế", errorKind: "data" },
  });
  expect((await again(ALL_BRANCHES, sale.l2.id)).status).toBe(400);
  expect((await again(home, sale.l2.id)).status).not.toBe(200);
  expect((await prisma.eInvoice.findUniqueOrThrow({ where: { id: sale.l2.id } })).status).toBe(
    "FAILED",
  );
  expect(await json<{ count: number }>(await again(lake, sale.l2.id))).toEqual({ count: 1 });
  expect(await prisma.eInvoice.findUniqueOrThrow({ where: { id: sale.l2.id } })).toMatchObject({
    status: "PENDING",
    error: null,
  });
});

it("Đối soát app: xem tất cả mỗi app một dòng cộng lại, nhận tiền và hủy lần nhận ở chi nhánh của app", async () => {
  const url = `/api/app-orders?from=${D}&to=${D}`;
  const report = async (at: string) =>
    json<ReconReport>(await recon(request(url, as(at)), noParams));
  const [all, atHome, atLake] = [
    await report(ALL_BRANCHES),
    await report(home),
    await report(lake),
  ];
  expect(all.channels.map((c) => [c.name, c.branchId, c.net])).toEqual([["GrabFood", "", 480_000]]);
  expect(atLake.channels.map((c) => [c.channelId, c.net])).toEqual([[app.lake.channel, 400_000]]);
  for (const key of ["orders", "gross", "commission", "net", "remaining", "openLines"] as const)
    expect(all.total[key]).toBe(atHome.total[key] + atLake.total[key]);
  expect(atLake.total).toEqual((await reconReport(lake, { from: D, to: D })).total);
  expect(all.total).toMatchObject({ orders: 3, gross: 600_000, net: 480_000, openLines: 3 });

  // Từng đơn của một app: hỏi đúng chi nhánh có app đó
  const lines = (at: string) =>
    reconLines(
      request(`/api/app-orders/lines?channelId=${app.lake.channel}&from=${D}&to=${D}`, as(at)),
      noParams,
    );
  const found = await json<ReconLines>(await lines(lake));
  expect(found.lines.map((l) => [l.id, l.branchId]).sort()).toEqual(
    app.lake.lines.map((id) => [id, lake]).sort(),
  );
  expect((await lines(home)).status).toBe(404);

  const file = await recon(request(url + "&export=xlsx", as(ALL_BRANCHES)), noParams);
  const orders = await sheet(file, "Từng đơn");
  expect(orders.rows.map((r) => r["Chi nhánh"]).sort()).toEqual([HOME_NAME, LAKE_NAME, LAKE_NAME]);

  const pay = (at: string) =>
    receive(
      request(
        "/api/app-orders/receipts",
        as(at, {
          channelId: app.lake.channel,
          lineIds: app.lake.lines,
          expected: 400_000,
          received: 400_000,
          receivedDay: NEXT,
        }),
      ),
      noParams,
    );
  expect((await pay(ALL_BRANCHES)).status).toBe(400);
  expect((await pay(home)).status).toBe(404);
  const mine = { in: [home, lake, stranger] };
  expect(
    await prisma.appReceipt.count({
      where: { OR: [{ branchId: mine }, { channelId: app.lake.channel }] },
    }),
  ).toBe(0);
  const receipt = await json<{ id: string; code: string }>(await pay(lake));
  expect(await prisma.appReceipt.findUniqueOrThrow({ where: { id: receipt.id } })).toMatchObject({
    branchId: lake,
    expected: 400_000,
  });

  const after = await report(ALL_BRANCHES);
  expect(after.receipts).toMatchObject([{ id: receipt.id, branchId: lake }]);
  expect(after.total).toMatchObject({ settled: 400_000, remaining: 80_000, openLines: 1 });
  expect((await report(home)).receipts).toEqual([]);

  const undo = (at: string) =>
    voidReceipt(
      request(`/api/app-orders/receipts/${receipt.id}/void`, as(at, { reason: "Chọn nhầm kỳ" })),
      params({ id: receipt.id }),
    );
  expect((await undo(home)).status).toBe(404);
  expect((await undo(lake)).status).toBe(200);
  expect((await report(ALL_BRANCHES)).total).toMatchObject({ settled: 0, remaining: 480_000 });
});

it("Nhật ký: gộp mọi chi nhánh theo thời gian, lật trang không sót, không lẫn quán khác", async () => {
  type Log = {
    rows: { id: string; branchId: string; action: string; entityLabel: string | null }[];
    nextCursor: string | null;
  };
  const page = async (at: string, more = "") =>
    json<Log>(await auditList(request(`/api/admin/audit?limit=5000${more}`, as(at)), noParams));
  const ids = (log: Log) => log.rows.map((r) => r.id);
  const newestFirst = (list: string[]) => [...list].sort().reverse();
  const [all, atHome, atLake] = [await page(ALL_BRANCHES), await page(home), await page(lake)];
  expect(atHome.rows.every((r) => r.branchId === home)).toBe(true);
  expect(atLake.rows.every((r) => r.branchId === lake)).toBe(true);
  expect(ids(all)).toEqual(newestFirst([...ids(atHome), ...ids(atLake)]));
  expect(all.rows.some((r) => r.branchId === stranger)).toBe(false);

  // Các dòng bài tự ghi: đủ cả hai nơi, mới nhất trước, không có dòng của quán khác
  const mine = await page(ALL_BRANCHES, `&q=${LOG}`);
  expect(mine.rows.map((r) => [r.entityLabel, r.branchId]).sort()).toEqual([
    [`${LOG} việc 1`, home],
    [`${LOG} việc 2`, lake],
    [`${LOG} việc 3`, home],
    [`${LOG} việc 4`, lake],
    [`${LOG} việc 5`, lake],
  ]);
  expect(ids(mine)).toEqual(newestFirst(ids(mine)));
  expect(ids(await page(lake, `&q=${LOG}`))).toEqual(
    mine.rows.filter((r) => r.branchId === lake).map((r) => r.id),
  );
  expect((await page(ALL_BRANCHES, `&q=${LOG}&userId=${newId()}`)).rows).toEqual([]);

  // Lật trang bằng mã dòng trên bảng đã gộp
  const seen: string[] = [];
  let cursor: string | null = null;
  do {
    const part: Log = await json<Log>(
      await auditList(
        request(
          `/api/admin/audit?limit=2&q=${LOG}${cursor ? `&cursor=${cursor}` : ""}`,
          as(ALL_BRANCHES),
        ),
        noParams,
      ),
    );
    expect(part.rows.length).toBeLessThanOrEqual(2);
    seen.push(...part.rows.map((r) => r.id));
    cursor = part.nextCursor;
  } while (cursor);
  expect(seen).toEqual(ids(mine));

  const file = await sheet(
    await auditList(request("/api/admin/audit?export=xlsx", as(ALL_BRANCHES)), noParams),
    "Nhật ký thao tác",
  );
  expect(file.header[0]).toBe("Chi nhánh");
  expect(new Set(file.rows.map((r) => r["Chi nhánh"]))).toEqual(new Set([HOME_NAME, LAKE_NAME]));
  const one = await sheet(
    await auditList(request("/api/admin/audit?export=xlsx", as(lake)), noParams),
    "Nhật ký thao tác",
  );
  expect(one.header).not.toContain("Chi nhánh");

  // Vai trò khác không xem gộp được
  const peek = await invoiceList(
    request(`/api/invoices?from=${D}&to=${D}`, {
      token: cashierToken,
      headers: { [BRANCH_HEADER]: ALL_BRANCHES },
    }),
    noParams,
  );
  expect(peek.status).toBe(403);
});
