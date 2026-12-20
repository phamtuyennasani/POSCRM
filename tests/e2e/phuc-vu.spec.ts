import { createCanvas } from "@napi-rs/canvas";
import { randomUUID, generateKeyPairSync, sign } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { loginWithPassword, call, openPos, ensureShift, SEED } from "./helpers";

async function waiter(request: APIRequestContext) {
  const login = await request.post("/api/auth/login", {
    headers: { "X-Client": "app" },
    data: {
      username: SEED.waiter.username,
      secret: SEED.waiter.pin,
      deviceName: "Kiểm thử phục vụ",
    },
  });
  expect(login.ok()).toBeTruthy();
  const { token } = await login.json();
  const headers = { "X-Client": "app", Authorization: "Bearer " + token };
  function send(
    url: string,
    data?: unknown,
    key = randomUUID(),
    approval?: { userId: string; pin: string },
  ) {
    return request.fetch(url, {
      headers: {
        ...headers,
        "Idempotency-Key": key,
        ...(approval ? { "X-Approval": JSON.stringify(approval) } : {}),
      },
      method: data ? "POST" : "GET",
      data,
    });
  }
  async function read<T>(url: string, data?: unknown): Promise<T> {
    const response = await send(url, data);
    expect(response.ok(), url + " · " + response.status()).toBeTruthy();
    return response.json();
  }
  return { read, send };
}
type Floor = { tables: { id: string; name: string; orderIds: string[] }[] };
type Bill = {
  order: {
    version: number;
    paymentRequest: { id: string; status: string } | null;
    items: { id: string; name: string; quantity: number }[];
  };
};
const requests = "/api/pos/payment-requests";

test("Phục vụ gọi chuyển khoản, quầy nhận và thu đủ một lần", async ({ page, request }) => {
  await openPos(page, SEED.cashier);
  await ensureShift(page);
  const app = await waiter(request);
  const floor = () => app.read<Floor>("/api/pos/floor");
  const free = (await floor()).tables.find((t) => !t.orderIds.length)!;
  const { products } = await app.read<{ products: { id: string; code: string }[] }>(
    "/api/menu/catalog",
  );
  const product = products.find((p) => p.code === "DEMO-M01")!;
  const { id } = await app.read<{ id: string }>("/api/orders", {
    type: "DINE_IN",
    tableIds: [free.id],
    guestCount: 2,
    note: "E2E gọi thanh toán",
  });
  const url = "/api/orders/" + id;
  const bill = async () => (await app.read<Bill>(url)).order;
  await app.read(url + "/items", {
    version: (await bill()).version,
    items: [{ productId: product.id, quantity: 1 }],
  });
  await app.read(url + "/send", { version: (await bill()).version });
  const version = (await bill()).version;
  const command = { orderId: id, action: "create", method: "BANK", invoice: true, version };
  const results = await Promise.all([app.send(requests, command), app.send(requests, command)]);
  expect(results.filter((r) => r.ok())).toHaveLength(1);
  const call = (await bill()).paymentRequest!;
  expect(call.status).toBe("PENDING");
  expect((await app.send(requests, { orderId: id, id: call.id, action: "accept" })).status()).toBe(
    403,
  );
  const banner = page.getByTestId("payment-call-banner");
  await expect(banner).toContainText(free.name, { timeout: 12000 });
  await expect(page.getByTestId("ban-" + free.name)).toContainText("Gọi thanh toán");
  await banner.getByText("Để sau").click();
  await expect(banner).toBeHidden();
  await page
    .getByRole("button", { name: /^Thông báo/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Mở thanh toán", exact: true }).first().click();
  const screen = page.getByTestId("man-thanh-toan");
  await expect(screen.getByRole("tab", { name: /Chuyển khoản/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByTestId("hoa-don-cong-ty")).toBeVisible();
  const receipts = async () =>
    (await app.read<{ notices: { kind: string; orderId: string }[] }>("/api/pos/notices")).notices
      .filter((n) => n.orderId === id)
      .map((n) => n.kind);
  await expect.poll(receipts).toContain("PAYMENT_ACCEPTED");
  expect((await app.send(requests, { orderId: id, id: call.id, action: "cancel" })).ok()).toBe(
    false,
  );
  // Khách đổi ý tại quầy, không phát hành hóa đơn trong bài thử.
  await screen.getByText("Xuất hóa đơn công ty", { exact: true }).click();
  await screen.getByText("Tôi đã thấy tiền về tài khoản của quán").click();
  await page.getByTestId("nut-thu-tien").click();
  await expect(page.getByTestId("da-thu-du")).toBeVisible();
  await expect.poll(receipts).toContain("PAYMENT_PAID");
  expect((await bill()).paymentRequest).toBeNull();
  expect((await floor()).tables.find((t) => t.id === free.id)?.orderIds).toEqual([]);
  await app.send("/api/auth/logout", {});
});

test("Phục vụ và thu ngân đồng thời nhận món QR chỉ ghi nhận một lần", async ({
  page,
  request,
}) => {
  const id = process.env.POS_TEST_QR_ID;
  test.skip(!id, "Cần lượt QR mẫu đang chờ ở CSDL thử.");
  await openPos(page, SEED.cashier);
  const app = await waiter(request);
  const { rows } = await app.read<{
    rows: { id: string; orderId: string; lines: { quantity: number }[] }[];
  }>("/api/guest-desk");
  const row = rows.find((r) => r.id === id)!;
  const count = async () =>
    (await app.read<Bill>("/api/orders/" + row.orderId)).order.items.reduce(
      (a, b) => a + b.quantity,
      0,
    );
  const before = await count();
  const data = { op: "decide", id, reasons: row.lines.map(() => null) };
  const [a, b] = await Promise.all([
    app.send("/api/guest-desk", data),
    page.request.post("/api/guest-desk", {
      headers: { origin: new URL(page.url()).origin, "Idempotency-Key": randomUUID() },
      data,
    }),
  ]);
  expect(a.ok() || b.ok()).toBeTruthy();
  expect(await count()).toBe(before + row.lines.reduce((s, i) => s + i.quantity, 0));
  await app.send("/api/auth/logout", {});
});

test("Nhận bàn có cọc, kiểm tra món nháp và duyệt đổi món hết", async ({ page, request }) => {
  await openPos(page, SEED.cashier);
  await ensureShift(page);
  const app = await waiter(request);
  const floor = await app.read<Floor>("/api/pos/floor");
  const free = floor.tables.filter((t) => !t.orderIds.length).at(-1)!;
  const { products } = await app.read<{ products: { id: string; code: string }[] }>(
    "/api/menu/catalog",
  );
  const old = products.find((p) => p.code === "DEMO-M01")!,
    next = products.find((p) => p.code === "DEMO-M02")!;
  const { customer } = await call<{ customer: { id: string } }>(page, "POST", "/api/customers", {
    name: "Lịch thử ứng dụng",
    phone: "09" + String(Date.now()).slice(-8),
  });
  const booking = await call<{ id: string }>(page, "POST", "/api/reservations", {
    action: "book",
    customerId: customer.id,
    tableId: null,
    startAt: new Date().toISOString(),
    duration: 90,
    guests: 3,
    deposit: 20000,
    note: "Ghế trẻ em",
    items: [{ productId: old.id, quantity: 1 }],
  });
  const route = "/api/waiter/reservations";
  const { bookings } = await app.read<{
    bookings: { id: string; deposit: number; customer: string; note: string }[];
  }>(route);
  expect(bookings.find((b) => b.id === booking.id)).toMatchObject({
    deposit: 20000,
    customer: "Lịch thử ứng dụng",
    note: "Ghế trẻ em",
  });
  expect(
    (
      await app.send("/api/reservations", { action: "deposit", id: booking.id, amount: 1 })
    ).status(),
  ).toBe(403);
  const arrival = { id: booking.id, tableId: free.id };
  const { orderId } = await app.read<{ orderId: string }>(route, arrival);
  expect((await app.send(route, arrival)).ok()).toBe(false);
  const path = "/api/orders/" + orderId;
  const bill = async () => (await app.read<Bill>(path)).order;
  const draft = await bill();
  expect(draft).toMatchObject({ deposit: 20000, items: [{ status: "DRAFT", productId: old.id }] });
  await app.read(path + "/send", { version: draft.version });
  const sold = "/api/menu/products/" + old.id + "/sold-out";
  await call(page, "POST", sold, { soldOut: true, until: "day" });
  try {
    const sent = await bill();
    expect(sent.items[0]).toMatchObject({ soldOut: true, status: "SENT" });
    const url = "/api/waiter/order";
    const command = {
      action: "replace",
      orderId,
      itemId: sent.items[0].id,
      version: sent.version,
      item: { productId: next.id, quantity: 1 },
    };
    expect((await app.send(url, command)).ok()).toBe(false);
    const { approvers } = await app.read<{ approvers: { name: string; userId: string }[] }>(url);
    const manager = approvers.find((a) => a.name === SEED.manager.name)!;
    const approval = { userId: manager.userId, pin: SEED.manager.pin };
    // Món thay thế không tồn tại thì cả dòng cũ và phiên bản đều phải giữ nguyên.
    expect(
      (
        await app.send(
          url,
          { ...command, item: { productId: "Z".repeat(26) } },
          randomUUID(),
          approval,
        )
      ).ok(),
    ).toBe(false);
    expect(await bill()).toMatchObject({
      deposit: 20000,
      version: sent.version,
      items: [{ status: "SENT" }],
    });
    const changed = await app.send(url, command, randomUUID(), approval);
    expect(changed.ok(), String(changed.status())).toBe(true);
    expect((await bill()).items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ productId: old.id, status: "CANCELLED" }),
        expect.objectContaining({ productId: next.id, status: "DRAFT" }),
      ]),
    );
  } finally {
    await call(page, "POST", sold, { soldOut: false });
    await app.send("/api/auth/logout", {});
  }
});

test("Thiết bị phục vụ chờ duyệt, ghi nhận vào ca và ra ca bằng QR mới", async ({
  page,
  request,
}) => {
  const id = process.env.POS_TEST_SCHEDULE;
  test.skip(!id, "Cần ca đang diễn ra của phục vụ trong CSDL thử và bật QR trên máy thử.");
  test.setTimeout(140000);
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  const admin = "/api/admin/staff/clock";
  const { privateKey, publicKey: pk } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const publicKey = pk.export({ format: "der", type: "spki" }).toString("base64");
  async function send(data: object) {
    const res = await request.post("/api/clock", {
      headers: { "Idempotency-Key": randomUUID() },
      data,
    });
    if (!res.ok())
      throw Error("Chấm công " + res.status() + " · " + (await res.json()).error?.message);
    return res.json();
  }
  async function scan() {
    let qr = await call<{ code: string; remaining: number }>(page, "GET", admin + "?qr=1");
    if (qr.remaining < 1800) {
      await new Promise((r) => setTimeout(r, qr.remaining + 100));
      qr = await call(page, "GET", admin + "?qr=1");
    }
    return (await send({ op: "scan", publicKey, code: qr.code })).pass as string;
  }
  async function signed(pass: string, action?: string) {
    const username = SEED.waiter.username;
    const canvas = createCanvas(300, 300),
      ctx = canvas.getContext("2d");
    ctx.fillStyle = action === "IN" ? "#008866" : "#cc9955";
    ctx.fillRect(0, 0, 300, 300);
    const photo = action ? canvas.toBuffer("image/jpeg", 75).toString("base64") : "";
    const message = JSON.stringify([
      "poscrm.clock.v1",
      pass,
      username,
      action ? id : "",
      action ?? "",
      photo,
    ]);
    const signature = sign("sha256", Buffer.from(message), {
      key: privateKey,
      dsaEncoding: "ieee-p1363",
    }).toString("base64");
    return send({
      op: action ? "punch" : "lookup",
      pass,
      username,
      pin: SEED.waiter.pin,
      publicKey,
      signature,
      ...(action ? { id, action, photo } : {}),
    });
  }
  const pass = await scan();
  const pending = await signed(pass);
  expect(pending.pending).toBe(true);
  const devices = await call<{ id: string; code: string }[]>(page, "GET", admin);
  const device = devices.find((d) => d.code === pending.code)!;
  await call(page, "POST", admin, { id: device.id, approve: true });
  expect((await signed(pass)).rows).toContainEqual(expect.objectContaining({ id, action: "IN" }));
  await signed(pass, "IN");
  expect((await signed(pass)).rows).toContainEqual(expect.objectContaining({ id, action: "OUT" }));
  // Mỗi phút chỉ ghi một mốc. Dùng mã của phút kế tiếp cho lần ra ca.
  await new Promise((r) => setTimeout(r, 61000 - (Date.now() % 60000)));
  const next = await scan();
  await signed(next, "OUT");
  expect((await signed(next)).rows).toContainEqual(expect.objectContaining({ id, action: "DONE" }));
});
