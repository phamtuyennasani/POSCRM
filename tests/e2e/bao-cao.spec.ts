import { test, expect, type Page } from "@playwright/test";
import {
  SEED,
  addProduct,
  call,
  cancelCurrentOrder,
  ensureShift,
  freeTable,
  loginWithPassword,
  openPos,
  openTable,
} from "./helpers";

// Báo cáo vận hành (2.10, T2.12, T2.22): thu ngân in tạm tính hai lần, hủy món sau tạm tính, mở
// két; chủ quán thấy đủ ba sự việc ngay trong ngày. Bài này tự hủy đơn của mình khi xong.

const TABLE = "Bàn 8";

const managerPin = async (page: Page) => {
  const pin = page.getByRole("dialog", { name: "Cần quản lý duyệt" });
  for (const d of SEED.manager.pin) await pin.getByRole("button", { name: d, exact: true }).click();
  await expect(pin).toHaveCount(0);
};

const countOf = async (page: Page, kind: string) => {
  const text = await page.getByTestId(`dau-hieu-${kind}`).innerText();
  return Number(text.split("\n").find((l) => /^\d+$/.test(l.trim())));
};

const openAnomalies = async (page: Page) => {
  await page.goto("/quan-ly/bao-cao/bat-thuong");
  // Chưa có sự việc thì chỉ có ô đếm và thông báo trống.
  await expect(page.getByTestId("dau-hieu-CANCEL_AFTER_BILL")).toBeVisible();
};

test("T2.22 in tạm tính hai lần, hủy món sau tạm tính, mở két: chủ quán thấy ở Dấu hiệu bất thường", async ({
  browser,
}) => {
  const a = await browser.newContext();
  const b = await browser.newContext();
  const admin = await a.newPage();
  const pos = await b.newPage();
  await loginWithPassword(admin, SEED.owner.name, SEED.owner.password);
  await openAnomalies(admin);
  const before = {
    cancel: await countOf(admin, "CANCEL_AFTER_BILL"),
    bill: await countOf(admin, "MANY_BILLS"),
    drawer: await countOf(admin, "DRAWER"),
  };

  // Mở két cần ca đang mở, và lệnh mở két chỉ có khi hóa đơn in ra máy in mạng
  await ensureShift(admin);
  await call(admin, "PUT", "/api/admin/settings", { "receipt.printVia": "printer" });

  await openPos(pos, SEED.cashier);
  await freeTable(pos, TABLE);
  await openTable(pos, TABLE);
  await addProduct(pos, "DEMO-M01");
  await addProduct(pos, "DEMO-K01");
  await pos.getByRole("button", { name: /^Gửi bếp/ }).click();
  await expect(pos.getByText("Đã gửi bếp 2 món")).toBeVisible();

  // Khách xem tạm tính hai lần
  const bill = pos.getByTestId("nut-tam-tinh");
  await bill.click();
  await expect(bill).toHaveText("In tạm tính (1)");
  await bill.click();
  await expect(bill).toHaveText("In tạm tính (2)");

  // Rồi hủy một món: quản lý duyệt
  await pos.getByRole("button", { name: "Thao tác Gỏi cuốn tôm thịt" }).click();
  await pos.getByRole("button", { name: /Hủy món/ }).click();
  const cancel = pos.getByRole("dialog", { name: /^Hủy / });
  await cancel.getByRole("button", { name: "Khách đổi món" }).click();
  await cancel.getByTestId("xac-nhan-huy-mon").click();
  await managerPin(pos);
  await expect(pos.getByText("Đã hủy món, bếp nhận phiếu hủy")).toBeVisible();

  // Mở két: chọn "Khác" thì phải ghi lý do
  const reason = `Bài thử ${Date.now().toString(36)}`;
  await pos.getByTestId("ca-dang-mo").click();
  await pos.getByTestId("menu-mo-ket").click();
  const drawer = pos.getByRole("dialog", { name: "Mở két" });
  await drawer.getByRole("button", { name: "Khác", exact: true }).click();
  await expect(drawer.getByTestId("xac-nhan-mo-ket")).toBeDisabled();
  await drawer.getByLabel("Ghi lý do mở két").fill(reason);
  await drawer.getByTestId("xac-nhan-mo-ket").click();
  await managerPin(pos);
  await expect(pos.getByText("Đã mở két")).toBeVisible();

  // Chủ quán: ba ô tăng lên, danh sách có tên người làm và người duyệt
  await openAnomalies(admin);
  expect(await countOf(admin, "CANCEL_AFTER_BILL")).toBe(before.cancel + 1);
  expect(await countOf(admin, "MANY_BILLS")).toBe(before.bill + 1);
  expect(await countOf(admin, "DRAWER")).toBe(before.drawer + 1);
  const events = admin.getByTestId("bang-su-viec");
  const drawerRow = events.getByRole("row").filter({ hasText: reason });
  await expect(drawerRow).toContainText(SEED.cashier.name);
  await expect(drawerRow).toContainText(SEED.manager.name);

  // Bấm ô đếm thì danh sách chỉ còn loại đó
  await admin.getByTestId("dau-hieu-CANCEL_AFTER_BILL").click();
  await expect(events.getByRole("row").filter({ hasText: reason })).toHaveCount(0);
  await expect(events.getByRole("row").nth(1)).toContainText("Gỏi cuốn tôm thịt");
  await expect(events.getByRole("row").nth(1)).toContainText(TABLE);

  await cancelCurrentOrder(pos);
  await call(admin, "PUT", "/api/admin/settings", { "receipt.printVia": "browser" });
  await a.close();
  await b.close();
});

test("T2.12 ba trang báo cáo: đổi kỳ, đổi cách xem, mở hóa đơn, xuất Excel", async ({ page }) => {
  const day = (ago: number) =>
    new Date(Date.now() - ago * 86_400_000).toLocaleDateString("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
    });
  const [from, to] = [day(20), day(0)];
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);

  // Một hóa đơn có cả doanh thu và món hủy, kể cả khi chạy riêng trên dữ liệu mẫu mới.
  await ensureShift(page);
  const { products } = await call<{ products: { code: string; id: string }[] }>(
    page,
    "GET",
    "/api/menu/catalog",
  );
  const product = products.find((p) => p.code === "DEMO-M03");
  expect(product, "Cần thực đơn mẫu từ pnpm db:seed -- --demo").toBeDefined();
  const { payment } = await call<{ payment: { methods: { kind: string; id: string }[] } }>(
    page,
    "GET",
    "/api/pos/setup",
  );
  const { id, code } = await call<{ id: string; code: string }>(page, "POST", "/api/orders", {
    type: "TAKEAWAY",
  });
  const url = `/api/orders/${id}`;
  const { itemIds } = await call<{ itemIds: string[] }>(page, "POST", `${url}/items`, {
    items: [{ productId: product!.id, quantity: 2 }],
  });
  await call(page, "POST", `${url}/send`, {});
  await call(page, "POST", `${url}/items/${itemIds[0]}/cancel`, {
    quantity: 1,
    reason: "Kiểm thử báo cáo",
  });
  await call(page, "POST", "/api/kitchen/items", { action: "ready", itemIds });
  await call(page, "POST", "/api/kitchen/items", { action: "serve", itemIds });
  const { order } = await call<{ order: { totals: { total: number } } }>(page, "GET", url);
  const result = await call<{ completed: boolean }>(page, "POST", `${url}/payments`, {
    methodId: payment.methods.find((m) => m.kind === "CASH")!.id,
    amount: order.totals.total,
    print: false,
    openDrawer: false,
  });
  expect(result.completed).toBe(true);

  await page.goto(`/quan-ly/bao-cao/ban-hang?tu=${from}&den=${to}`);
  const revenue = page.getByTestId("doanh-thu-ky");
  await expect(revenue).toBeVisible();
  const total = (await revenue.innerText()).replace("đ", "");
  for (const [tab, table] of [
    ["Nhân viên", "bang-nhan-vien"],
    ["Phòng bàn", "bang-phong-ban"],
    ["Kênh bán", "bang-kenh"],
  ]) {
    await page.getByRole("tab", { name: tab }).click();
    await expect(page.getByTestId(table).getByRole("row").last()).toContainText(total);
  }
  // Đổi kỳ: địa chỉ trang đổi theo, gửi đường dẫn cho người khác thì mở đúng kỳ đó
  await page.getByRole("button", { name: "7 ngày" }).click();
  await expect(page).toHaveURL(/tu=.*den=/);

  const file = await page.request.get(`/api/reports/sales?from=${from}&to=${to}&export=xlsx`);
  expect(file.ok()).toBe(true);
  expect(file.headers()["content-type"]).toContain("spreadsheetml");

  await page.goto(`/quan-ly/bao-cao/huy-giam-hoan?tu=${from}&den=${to}`);
  await expect(page.getByTestId("bang-huy-mon")).toBeVisible();
  const link = page.getByTestId("bang-huy-mon").getByRole("link", { name: code, exact: true });
  await link.click();
  await expect(page).toHaveURL(/\/quan-ly\/hoa-don\?don=/);
  await expect(page.getByRole("heading", { name: code })).toBeVisible();
});

test("T2.12 thu ngân không vào được ba trang báo cáo cả quán", async ({ page }) => {
  await openPos(page, SEED.cashier);
  for (const path of ["ban-hang", "huy-giam-hoan", "bat-thuong"]) {
    await page.goto(`/quan-ly/bao-cao/${path}`);
    await expect(page).toHaveURL(/\/thu-ngan$/);
  }
});
