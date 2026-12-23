import { expect } from "vitest";
import * as deskRoute from "@/app/api/guest-desk/route";
import { prisma } from "@/lib/db";
import { newId } from "@/lib/id";
import { branchAction, manageBranch } from "@/modules/extensions/branches";
import { addItems, openOrder, sendToKitchen } from "@/modules/orders/orders";
import type { Gateway } from "@/modules/payments/gateway-names";
import { saveGateway, switchGateway } from "@/modules/payments/gateways";
import { ensurePaymentMethods, updatePaymentMethod } from "@/modules/payments/methods";
import {
  ensureOpenShift,
  ensureSeed,
  loginAs,
  noParams,
  request,
  resetUser,
  userId,
} from "./helpers";

// Dữ liệu dùng chung cho các bài về cổng báo tiền về: hai chi nhánh, mỗi chi nhánh một món 100.000đ và
// một ca đang mở. Gói tin và khóa trong các bài đều là đồ giả, không bài nào gọi tới Pay2S hay SePay.

export const ACCOUNT = "0071000123456";
export const BANK = {
  bankBin: "970436",
  bankName: "Vietcombank",
  accountNo: ACCOUNT,
  accountName: "NHA HANG THU",
};
export const OLD_ACCOUNT = "1111222233"; // tài khoản VietQR khi không bật cổng nào

export const kit = {
  b: "",
  c: "",
  u: "",
  code2: "", // mã chi nhánh thứ hai
  owner: "",
  cashier: "",
  waiter: "",
  product: {} as Record<string, string>,
  bankMethod: {} as Record<string, string>,
};
export const act = (branchId = kit.b) => ({
  branchId,
  userId: kit.u,
  userName: "Minh",
  roleCode: "OWNER",
});

export async function startKit(code2: string) {
  kit.code2 = code2;
  kit.b = (await ensureSeed()).branch.id;
  kit.u = await userId("minh");
  for (const name of ["mai", "tuan"]) await resetUser(name);
  kit.owner = await loginAs("minh", "chuquan123");
  kit.cashier = await loginAs("mai", "1111");
  kit.waiter = await loginAs("tuan", "3333", "app");
  const branch = branchAction.parse({
    op: "create",
    name: `Chi nhánh thử ${code2}`,
    code: code2,
    address: "2 Phố Thử",
    phone: "",
    taxCode: "",
  });
  kit.c = (await manageBranch(act(), branch, newId())).id;
  for (const branchId of [kit.b, kit.c]) {
    await ensureOpenShift(act(branchId));
    const methods = await ensurePaymentMethods(branchId);
    kit.bankMethod[branchId] = methods.find((m) => m.kind === "BANK")!.id;
    const category = await prisma.category.create({ data: { branchId, name: `Món ${code2}` } });
    const data = {
      branchId,
      categoryId: category.id,
      code: code2,
      name: "Món thử",
      price: 100_000,
    };
    kit.product[branchId] = (await prisma.product.create({ data })).id;
  }
  await updatePaymentMethod(act(), kit.bankMethod[kit.b], {
    name: "Chuyển khoản",
    active: true,
    config: { ...BANK, accountNo: OLD_ACCOUNT },
  });
}
/** Các tệp kiểm thử dùng chung một cơ sở dữ liệu: trả chủ quán về đúng số chi nhánh như trước. */
export async function stopKit() {
  await prisma.gatewayLink.deleteMany({});
  await prisma.userBranchRole.deleteMany({ where: { branchId: kit.c } });
  await prisma.branch.update({ where: { id: kit.c }, data: { active: false } });
}

export interface GatewayState {
  key?: string;
  enabled?: boolean;
  autoPay?: boolean;
  bankBin?: string;
  accountNo?: string;
}
/** Cài một cổng như chủ quán làm trên trang Quản lý. */
export async function setGateway(
  provider: Gateway,
  { key, enabled = true, autoPay = true, ...bank }: GatewayState = {},
  branchId = kit.b,
) {
  const editor = { actor: act(branchId), canCollect: true };
  await saveGateway(editor, { ...BANK, ...bank, provider, key });
  await switchGateway(editor, { provider, enabled });
  return switchGateway(editor, { autoPay });
}

export async function newOrder(branchId = kit.b, sent = true) {
  const o = await openOrder(act(branchId), { type: "TAKEAWAY" });
  await addItems(act(branchId), o.id, null, [{ productId: kit.product[branchId], quantity: 1 }]);
  if (sent) await sendToKitchen(act(branchId), o.id, null);
  const row = await prisma.order.findUniqueOrThrow({ where: { id: o.id } });
  const memo = (branchId === kit.b ? "CN1" : kit.code2) + row.code.replace("-", "");
  return { id: row.id, code: row.code, total: row.total, memo };
}
export const state = (id: string) =>
  prisma.order.findUniqueOrThrow({
    where: { id },
    select: { status: true, paidTotal: true, paymentStatus: true },
  });
export const credits = () => prisma.bankCredit.count();
export const payments = (orderId: string) =>
  prisma.payment.count({ where: { orderId, voidedAt: null } });
export const deskPost = (body: object, token = kit.cashier) =>
  deskRoute.POST(
    request("/api/guest-desk", { token, body, headers: { "idempotency-key": newId() } }),
    noParams,
  );
export async function accepted(r: Response) {
  expect(r.status).toBe(200);
  expect(await r.json()).toEqual({ success: true });
}
