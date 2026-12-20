import { beforeAll, afterAll, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { P } from "@/modules/auth/permissions";
import { findSession, SESSION_COOKIE, revokeUserSessions } from "@/modules/auth/session";
import { LOCK_COOKIE, lockedScreen } from "@/modules/auth/screen-lock";
import { createUser } from "@/modules/users/users";
import { currentShift, closeShift, reprintShift } from "@/modules/shifts/shifts";
import { receiptDoc } from "@/modules/payments/payments";
import { ensurePaymentMethods } from "@/modules/payments/methods";
import { GET, POST } from "@/app/api/pos/duty/route";
import { GET as report } from "@/app/api/pos/shift-report/route";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { POST as pay } from "@/app/api/orders/[id]/payments/route";
import {
  ensureOpenShift,
  ensureSeed,
  loginAs,
  noParams,
  params,
  request,
  resetUser,
  userId,
} from "./helpers";

let manager: string, mai: string, second: string, branchId: string;
const url = "/api/pos/duty";
const signIn = () => loginAs("hoa", "2222");
function change(
  token: string,
  currentCashierId: string | null,
  cashierId: string | null,
  pin?: string,
  approver = manager,
) {
  return POST(
    request(url, {
      token,
      body: { currentCashierId, cashierId },
      headers: pin ? { "x-approval": JSON.stringify({ userId: approver, pin }) } : {},
    }),
    noParams,
  );
}
function cookie(res: Response, key = SESSION_COOKIE) {
  expect(res.status).toBe(200);
  const value = res.headers.get("set-cookie")?.match(new RegExp(key + "=([^;, ]+)"))?.[1];
  expect(value).toBeTruthy();
  return value!;
}
beforeAll(async () => {
  branchId = (await ensureSeed()).branch.id;
  await resetUser("hoa");
  await resetUser("mai");
  manager = await userId("hoa");
  mai = await userId("mai");
  const { roleId } = await prisma.userBranchRole.findFirstOrThrow({
    where: { userId: mai, branchId },
  });
  second = (
    await createUser(
      { branchId, userId: manager, userName: "Hòa" },
      {
        roleId,
        displayName: "Lan trực quầy",
        username: "truc." + Date.now(),
        loginMethod: "PIN",
        secret: "4728",
        ownDataOnly: true,
      },
    )
  ).id;
});
afterAll(async () => {
  if (second) await prisma.user.update({ where: { id: second }, data: { active: false } });
  await resetUser("hoa");
});

it("chỉ quản lý được giao quầy, kiểm tra lại người nhận dù danh sách đã tải", async () => {
  const token = await signIn();
  const list = await (await GET(request(url, { token }), noParams)).json();
  expect(list.cashiers).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: mai }),
      expect.objectContaining({ id: second }),
    ]),
  );
  expect(list.cashiers).not.toContainEqual(expect.objectContaining({ id: manager }));
  for (const who of [manager, await userId("long"), await userId("tuan")]) {
    expect((await change(token, null, who)).status).toBe(403);
  }
  await prisma.user.update({
    where: { id: second },
    data: { lockedUntil: new Date(Date.now() + 120000) },
  });
  try {
    expect((await change(token, null, second)).status).toBe(403);
  } finally {
    await prisma.user.update({ where: { id: second }, data: { lockedUntil: null } });
  }
  expect((await findSession(token))?.userId).toBe(manager);
  const ordinary = await loginAs("mai", "1111");
  expect((await GET(request(url, { token: ordinary }), noParams)).status).toBe(403);
  expect((await change(ordinary, null, second, "2222")).status).toBe(403);
});

it("giữ phiên quản lý trên đúng máy, dùng quyền thu ngân và chỉ chấp nhận PIN người giao khi đổi hoặc trở lại", async () => {
  const original = await signIn(),
    other = await signIn();
  const t = cookie(await change(original, null, mai));
  expect(await findSession(original)).toBeNull();
  expect((await findSession(other))?.roleCode).toBe("MANAGER");
  const active = (await findSession(t))!;
  expect(active).toMatchObject({
    userId: mai,
    roleCode: "CASHIER",
    dutyManager: { id: manager },
    grants: { [P.VOID_DISCOUNT]: "APPROVAL" },
  });
  expect(active.grants[P.REFUND]).toBeUndefined();
  expect((await report(request("/api/pos/shift-report", { token: t }), noParams)).status).toBe(403);
  expect((await change(t, null, second)).status).toBe(409);
  for (const to of [second, null]) {
    expect((await change(t, mai, to)).status).toBe(403);
    expect((await change(t, mai, to, "1111", mai)).status).toBe(403);
    expect((await change(t, mai, to, "1111")).status).toBe(401);
    expect((await findSession(t))?.userId).toBe(mai);
  }
  const swapped = cookie(await change(t, mai, second, "2222"));
  expect(await findSession(t)).toBeNull();
  expect(await findSession(swapped)).toMatchObject({
    userId: second,
    ownDataOnly: true,
    roleCode: "CASHIER",
  });
  const back = cookie(await change(swapped, second, null, "2222"));
  expect(await findSession(swapped)).toBeNull();
  expect(await findSession(back)).toMatchObject({
    sessionId: active.sessionId,
    userId: manager,
    roleCode: "MANAGER",
  });
  const audit = await prisma.auditLog.findFirstOrThrow({
    where: {
      action: "auth.duty",
      approvedById: manager,
      after: { path: "$.ma_nguoi_truc", equals: second },
    },
  });
  expect(audit.before).toMatchObject({ ma_nguoi_truc: mai });
  expect(audit.userId).toBe(manager);
});

it("một mã phiên chỉ giao được một lần và thu hồi người trực không trả lại quyền quản lý", async () => {
  const t = await signIn();
  const results = await Promise.all([change(t, null, mai), change(t, null, second)]);
  const ok = results.filter((r) => r.ok);
  expect(ok).toHaveLength(1);
  const next = cookie(ok[0]);
  await revokeUserSessions((await findSession(next))!.userId);
  expect(await findSession(next)).toBeNull();
});

it("khóa quầy vô hiệu hóa phiên, chỉ người trực hoặc quản lý được mở bằng mã riêng", async () => {
  const first = cookie(await change(await signIn(), null, mai));
  const lock = async (token: string) =>
    cookie(
      await logout(request("/api/auth/logout?lock=1", { token, method: "POST" }), noParams),
      LOCK_COOKIE,
    );
  const unlock = (key: string, id: string, secret: string) =>
    login(
      request("/api/auth/login", {
        headers: { cookie: LOCK_COOKIE + "=" + key },
        body: { userId: id, branchId, secret },
      }),
      noParams,
    );
  const key = await lock(first);
  expect(await findSession(first)).toBeNull();
  expect(await findSession(key)).toBeNull();
  expect((await lockedScreen(key))?.users.map((u) => u.id).sort()).toEqual([mai, manager].sort());
  expect((await unlock(key, second, "4728")).status).toBe(403);
  const otherLogin = await login(
    request("/api/auth/login", {
      headers: { cookie: LOCK_COOKIE + "=" + key },
      body: { username: "long", secret: "4444" },
    }),
    noParams,
  );
  expect(otherLogin.status).toBe(403);
  expect((await unlock(key, manager, "1111")).status).toBe(401);
  const same = cookie(await unlock(key, mai, "1111"));
  expect(await findSession(same)).toMatchObject({ userId: mai, dutyManager: { id: manager } });
  expect(await lockedScreen(key)).toBeNull();
  const back = cookie(await unlock(await lock(same), manager, "2222"));
  expect((await findSession(back))?.roleCode).toBe("MANAGER");
});

async function sale(token: string, shiftId: string, cashier: string) {
  const cash = (await ensurePaymentMethods(branchId)).find((m) => m.kind === "CASH")!;
  const { id } = await prisma.order.create({
    data: {
      branchId,
      code: "DUTY-" + Date.now(),
      type: "TAKEAWAY",
      staffId: manager,
      businessDay: new Date().toISOString().slice(0, 10),
      openedAt: new Date(),
      itemsTotal: 50000,
      total: 50000,
      items: {
        create: {
          name: "Trà",
          quantity: 1,
          unit: "ly",
          unitPrice: 50000,
          amount: 50000,
          status: "SERVED",
        },
      },
    },
  });
  const res = await pay(
    request("/api/orders/" + id + "/payments", {
      token,
      body: { methodId: cash.id, amount: 50000 },
    }),
    params({ id }),
  );
  expect(res.status, JSON.stringify(await res.json())).toBe(200);
  expect(await prisma.payment.findFirst({ where: { orderId: id } })).toMatchObject({
    shiftId,
    createdBy: cashier,
  });
  return id;
}

it("hai người thu trong cùng ca, hóa đơn và phiếu bàn giao in lại vẫn đúng tên và số tiền", async () => {
  const actor = { branchId, userId: manager, userName: "Hòa" };
  const shiftId = await ensureOpenShift(actor);
  const before = (await currentShift(branchId)).shift!;
  const t1 = cookie(await change(await signIn(), null, mai));
  const first = await sale(t1, shiftId, mai);
  const t2 = cookie(await change(t1, mai, second, "2222"));
  const last = await sale(t2, shiftId, second);
  const back = cookie(await change(t2, second, null, "2222"));
  expect((await findSession(back))?.userId).toBe(manager);
  const view = (await currentShift(branchId)).shift!;
  expect(view.id).toBe(shiftId);
  expect(view.openedBy).toBe(before.openedBy);
  expect(view.summary.collectors).toEqual(expect.arrayContaining(["Mai", "Lan trực quầy"]));
  expect(view.summary.expectedCash).toBe(before.summary.expectedCash + 100000);
  expect(view.summary.receipts).toBe(before.summary.receipts + 2);
  expect(JSON.stringify(await receiptDoc(branchId, first, true))).toContain("Thu ngân: Mai");
  expect(JSON.stringify(await receiptDoc(branchId, last, true))).toContain(
    "Thu ngân: Lan trực quầy",
  );
  await closeShift(actor, shiftId, {
    countedCash: view.summary.expectedCash,
    expectedCash: view.summary.expectedCash,
    print: false,
    foreignCount: view.summary.foreign?.map((r) => ({
      code: r.code,
      expected: r.expected,
      counted: r.expected,
    })),
  });
  await reprintShift(actor, shiftId);
  const job = await prisma.outboxJob.findFirstOrThrow({
    where: { dedupeKey: { startsWith: "print:shift:" + shiftId + ":" } },
    orderBy: { createdAt: "desc" },
  });
  expect(job.payload).toMatchObject({
    doc: {
      blocks: expect.arrayContaining([
        expect.objectContaining({ left: "Người mở ca", right: before.openedBy }),
        expect.objectContaining({ left: "Người thu tiền", right: "Mai" }),
        expect.objectContaining({ left: "Người thu tiền", right: "Lan trực quầy" }),
      ]),
    },
  });
});

it("tài khoản người trực đổi vai trò giữa ca thì không còn dùng được phiên đã giao", async () => {
  const t = cookie(await change(await signIn(), null, second));
  const where = { userId_branchId: { userId: second, branchId } };
  const { roleId } = await prisma.userBranchRole.findUniqueOrThrow({ where });
  const role = await prisma.userBranchRole.findUniqueOrThrow({
    where: { userId_branchId: { userId: manager, branchId } },
  });
  try {
    await prisma.userBranchRole.update({ where, data: { roleId: role.roleId } });
    expect(await findSession(t)).toBeNull();
    expect((await change(t, second, null, "2222")).status).toBe(401);
  } finally {
    await prisma.userBranchRole.update({ where, data: { roleId } });
    await revokeUserSessions(second);
  }
});
