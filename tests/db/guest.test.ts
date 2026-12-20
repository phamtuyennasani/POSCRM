import { beforeAll, afterAll, it, expect, vi } from "vitest";
import { newId } from "@/lib/id";
import { prisma } from "@/lib/db";
import { ensureSeed, userId, ensureOpenShift, noParams, request } from "./helpers";
import { GET as reportShifts } from "@/app/api/reports/shifts/route";
import { createSession, newToken, hashToken } from "@/modules/auth/session";
import { addItems, openOrder, sendToKitchen, serveItem, returnItem } from "@/modules/orders/orders";
import { createCategory } from "@/modules/menu/categories";
import { ensurePaymentMethods } from "@/modules/payments/methods";
import { transferContent } from "@/modules/payments/vietqr";
import { publicMenu, signed, near } from "@/modules/guest/catalog";
import { submitRequest, requestStatus, resolveRequest, submit } from "@/modules/guest/requests";
import { invoiceLink, submitBuyer, requestBooking, confirmBooking } from "@/modules/guest/forms";
import { receiveCredit, creditInput } from "@/modules/guest/credit";
import { allowedPath, limit, zone, remotePassword } from "@/modules/access/zone";
import { GET } from "@/app/api/admin/staff/route";
let b: string, u: string, t: string, p: string, code: string;
const a = () => ({ branchId: b, userId: u, userName: "Minh" });
const send = (token: string, n = 1) =>
  submitRequest(
    submit.parse({
      code,
      token,
      kind: "ORDER",
      lines: Array.from({ length: n }, () => ({ productId: p, quantity: 1 })),
    }),
  );
const get = (token: string) =>
  prisma.qrOrderRequest.findUniqueOrThrow({ where: { tokenHash: hashToken(token) } });
beforeAll(async () => {
  b = (await ensureSeed()).branch.id;
  u = await userId("minh");
  await ensureOpenShift(a());
  await ensurePaymentMethods(b);
  const stationId = (
    await prisma.station.findFirstOrThrow({ where: { branchId: b, name: "Bếp nóng" } })
  ).id;
  const c = await createCategory(a(), { name: "Món của khách", stationId, active: true });
  p = (
    await prisma.product.create({
      data: { code: "GD5TEST", name: "Mì thử", branchId: b, categoryId: c.id, price: 50000 },
    })
  ).id;
  const area = await prisma.area.create({ data: { branchId: b, name: "Khu QR" } });
  t = (
    await prisma.diningTable.create({
      data: { branchId: b, name: "QR 1", seats: 4, areaId: area.id },
    })
  ).id;
  const policy = await prisma.guestPolicy.create({
    data: {
      branchId: b,
      enabled: true,
      invoice: true,
      booking: true,
      autoPay: true,
      operatorId: u,
      hidden: [],
    },
  });
  code = signed(policy, t);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  if (b) await prisma.guestPolicy.deleteMany({ where: { branchId: b } });
});
it("T5.6 phân vùng, dữ liệu công khai và quyền nội bộ", async () => {
  expect(zone("example.org")).toBe("unknown");
  for (const path of [
    "/api/auth/users",
    "/api/admin/staff",
    "/quan-ly",
    "/api/clock",
    "/api/reports",
    "/thu-ngan",
  ])
    expect(allowedPath("guest", path, "GET")).toBe(false);
  expect(allowedPath("remote", "/api/reports/x", "POST")).toBe(false);
  expect(remotePassword("1234")).toBe(false);
  const listing = "/api/reports/shifts";
  expect(allowedPath("remote", listing, "GET")).toBe(true);
  expect(allowedPath("remote", listing, "POST")).toBe(false);
  expect(allowedPath("remote", "/api/shifts", "GET")).toBe(false);
  expect(allowedPath("guest", listing, "GET")).toBe(false);
  const shiftsFor = async (userId: string) => {
    const { token } = await createSession({ branchId: b, userId, hours: 1 });
    return reportShifts(request(listing, { token }), noParams);
  };
  expect((await shiftsFor(await userId("long"))).status).toBe(403);
  const response = await shiftsFor(u);
  expect(response.status).toBe(200);
  const { shifts } = await response.json();
  expect(Object.keys(shifts[0]).sort()).toEqual([
    "closedAt",
    "id",
    "name",
    "openedAt",
    "openedBy",
    "status",
  ]);
  expect((await GET(request("/api/admin/staff"), noParams)).status).toBe(401);
  const menu = JSON.stringify(await publicMenu(code));
  expect(menu).not.toMatch(/branchId|staffId|customerId|phone|operatorId|unitCost|password|userId/);
});
it("T5.7 chữ ký, hạn mức và khoảng cách", async () => {
  await expect(publicMenu(code + "a")).rejects.toThrow("hiệu lực");
  const id = newId();
  expect(limit(id, 1)).toBe(true);
  expect(limit(id, 1)).toBe(false);
  expect(() => near({ radius: 50, lat: 10, lng: 106 }, { lat: 11, lng: 106 })).toThrow("phạm vi");
});
it("T5.8, T5.14 hai máy duyệt, không gộp nháp, chỉ gửi một lần và lý do hiện cho khách", async () => {
  const o = await openOrder(a(), { tableIds: [t] });
  const { itemIds } = await addItems(a(), o.id, null, [{ productId: p, quantity: 1 }]);
  const before = await prisma.order.findUniqueOrThrow({ where: { id: o.id } });
  const token = newToken();
  await send(token, 2);
  await send(token, 2);
  const { id } = await get(token);
  expect(await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).toEqual(before);
  expect(await prisma.kitchenTicket.count({ where: { orderId: o.id } })).toBe(0);
  const d = { id, reasons: [null, "Đã hết phần thứ hai"] };
  await Promise.all([
    resolveRequest(a(), d),
    resolveRequest({ ...a(), userId: await userId("tuan") }, d),
  ]);
  expect(await prisma.kitchenTicket.count({ where: { orderId: o.id } })).toBe(1);
  expect(
    await prisma.orderItem.count({ where: { orderId: o.id, source: "QR", status: "SENT" } }),
  ).toBe(1);
  expect((await prisma.orderItem.findUniqueOrThrow({ where: { id: itemIds[0] } })).status).toBe(
    "DRAFT",
  );
  expect((await requestStatus(token)).lines[1].reason).toContain("Đã hết");
});
it("5.4.4 chọn báo bếp ngay vẫn chỉ tạo một phiếu khi khách gửi lại", async () => {
  const policy = (autoSend: boolean) =>
    prisma.guestPolicy.update({ where: { branchId: b }, data: { autoSend } });
  await policy(true);
  try {
    const token = newToken();
    const r = await send(token);
    expect(r.status).toBe("ACCEPTED");
    expect(r.lines[0].status).toBe("SENT");
    const orderId = (await get(token)).orderId!;
    const count = await prisma.kitchenTicket.count({ where: { orderId } });
    await send(token);
    expect(await prisma.qrOrderRequest.count({ where: { tokenHash: hashToken(token) } })).toBe(1);
    expect(await prisma.kitchenTicket.count({ where: { orderId } })).toBe(count);
  } finally {
    await policy(false);
  }
});
it("khách QR thấy món lấy trực tiếp chờ mang ra, chỉ hiện đã ra sau khi giao", async () => {
  await prisma.product.update({ where: { id: p }, data: { kitchenHidden: true } });
  try {
    const token = newToken();
    await send(token);
    const { id } = await get(token);
    await resolveRequest(a(), { id, reasons: [null] });
    expect((await requestStatus(token)).lines[0].status).toBe("READY");
    const req = await get(token);
    const [line] = req.lines as unknown as { itemId: string }[];
    await serveItem(a(), req.orderId!, null, line.itemId);
    expect((await requestStatus(token)).lines[0].status).toBe("SERVED");
    await returnItem(a(), req.orderId!, null, line.itemId, 1);
    expect((await requestStatus(token)).lines[0].status).toBe("RETURNED");
  } finally {
    await prisma.product.update({ where: { id: p }, data: { kitchenHidden: false } });
  }
});
it("T5.9 món đã hết tự ẩn và bị từ chối", async () => {
  await prisma.product.update({
    where: { id: p },
    data: { soldOutUntil: new Date(Date.now() + 60000) },
  });
  expect((await publicMenu(code)).items.some((i) => i.id === p)).toBe(false);
  await expect(send(newToken())).rejects.toThrow("hết");
  await prisma.product.update({ where: { id: p }, data: { soldOutUntil: null } });
});
it("T5.14 quá hạn tự hủy, không phát sinh món", async () => {
  const token = newToken();
  await send(token);
  const { id } = await get(token);
  await prisma.qrOrderRequest.update({ where: { id }, data: { expiresAt: new Date(0) } });
  expect((await resolveRequest(a(), { id, reasons: [null] })).status).toBe("EXPIRED");
  expect((await requestStatus(token)).status).toBe("EXPIRED");
});
it("T5.10, T5.11 và 5.5.1 báo có sai giữ đơn, gửi trùng khớp một lần và lấy đúng người mua", async () => {
  const o = await openOrder(a(), { type: "TAKEAWAY" });
  await addItems(a(), o.id, null, [{ productId: p, quantity: 1 }]);
  await sendToKitchen(a(), o.id, null);
  const order = await prisma.order.findUniqueOrThrow({ where: { id: o.id } });
  vi.stubEnv("POS_LAN_URL", "http://localhost");
  const link = await invoiceLink(b, o.id);
  const token = link!.split("=")[1];
  const buyer = {
    taxCode: "0123456789",
    company: "Công ty thử",
    email: "",
    address: "",
    buyerName: "",
  };
  await submitBuyer(token, buyer);
  await expect(submitBuyer(token, buyer)).rejects.toThrow("đã dùng");
  const d = creditInput.parse({
    amount: order.total,
    memo: transferContent(o.code),
    reference: newId(),
    currency: "VND",
    direction: "IN",
  });
  expect(
    (await receiveCredit(b, { ...d, amount: d.amount + 100, reference: newId() })).status,
  ).toBe("UNMATCHED");
  expect((await receiveCredit(b, { ...d, memo: "không khớp", reference: newId() })).status).toBe(
    "UNMATCHED",
  );
  expect(await prisma.payment.count({ where: { orderId: o.id } })).toBe(0);
  await Promise.all([receiveCredit(b, d), receiveCredit(b, d)]);
  expect((await receiveCredit(b, d)).status).toBe("PAID");
  expect(await prisma.payment.count({ where: { orderId: o.id } })).toBe(1);
  expect((await prisma.eInvoice.findUniqueOrThrow({ where: { orderId: o.id } })).buyerCompany).toBe(
    buyer.company,
  );
  await expect(receiveCredit(b, { ...d, amount: d.amount + 100 })).rejects.toThrow(
    "thông tin khác",
  );
});
it("5.5.2 yêu cầu online chỉ vào lịch sau khi duyệt", async () => {
  const data = {
    name: "Thử đặt",
    phone: "0901237890",
    guests: 2,
    note: "",
    startAt: new Date(Date.now() + 86400000).toISOString(),
  };
  await requestBooking(signed({ branchId: b, revision: 1 }, "book"), newToken(), data);
  const r = await prisma.guestForm.findFirstOrThrow({ where: { kind: "BOOK", branchId: b } });
  const { bookingId } = await confirmBooking(a(), r.id, t);
  expect(
    await prisma.reservation.count({ where: { id: bookingId!, tableId: t, status: "BOOKED" } }),
  ).toBe(1);
  await expect(confirmBooking(a(), r.id, t)).rejects.toThrow("xử lý");
});
