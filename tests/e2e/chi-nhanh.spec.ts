import { test, expect, type Page } from "@playwright/test";
import { SEED, call, loginWithPassword, loginWithPin } from "./helpers";

type Access = { active: string; branches: { id: string; name: string }[] };

/** Bảo đảm có chi nhánh thứ hai, để các bài dưới chạy được cả khi chạy riêng. */
async function secondBranch(page: Page) {
  const name = "Chi nhánh thử";
  await page.goto("/quan-ly/chi-nhanh");
  const row = page.getByRole("row", { name: new RegExp(name) });
  if (await row.count()) {
    const on = row.getByRole("switch", { name: "Bật " + name });
    if (await on.count()) await on.click();
  } else {
    await page.getByRole("main").getByRole("button", { name: "Thêm chi nhánh" }).click();
    const dialog = page.getByRole("dialog", { name: "Thêm chi nhánh" });
    await dialog.getByLabel(/^Tên chi nhánh/).fill(name);
    await dialog.getByLabel(/^Mã/).first().fill("CNT");
    await dialog.getByLabel(/^Địa chỉ/).fill("1 Phố Thử");
    await dialog.getByRole("button", { name: "Thêm chi nhánh" }).click();
    await expect(dialog).toBeHidden();
  }
  await expect(row.getByRole("switch", { name: "Tắt " + name })).toBeChecked();
  return name;
}

/** Hàng lọc dưới tiêu đề trang. */
const filter = (page: Page) => page.getByRole("group", { name: "Lọc chi nhánh" });

// Các bài khác chạy trên quán một chi nhánh: xong bài nào thì tắt chi nhánh thử của bài đó.
test.afterEach(async ({ page }) => {
  const access = await page.request.get("/api/branches");
  if (!access.ok()) return;
  const { branches } = (await access.json()) as Access;
  const extra = branches.find((b) => b.name === "Chi nhánh thử");
  const home = branches.find((b) => b.name !== "Chi nhánh thử");
  if (!extra || !home) return;
  // Chi nhánh chính không tắt được, nên trả về nơi cũ trước
  await call(page, "POST", "/api/admin/chi-nhanh", { op: "main", target: home.id });
  await call(page, "POST", "/api/admin/chi-nhanh", {
    op: "active",
    target: extra.id,
    active: false,
  });
});

test("Trang khai báo mở ra là chi nhánh chính, lọc sang nơi khác để thao tác, phiên không đổi", async ({
  page,
}) => {
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  const get = () => call<Access>(page, "GET", "/api/branches");
  const initial = await get();
  const home = initial.branches.find((b) => b.id === initial.active)!.name;
  const other = await secondBranch(page);
  // Không có ô chọn chi nhánh đang quản lý ở thanh trên cùng
  await expect(page.getByRole("button", { name: /^Chi nhánh đang quản lý/ })).toHaveCount(0);

  await page.goto("/quan-ly/ban");
  const main = page.getByRole("main");
  const pill = (name: string) => filter(page).getByRole("button", { name, exact: true });
  await expect(pill(home)).toHaveAttribute("aria-pressed", "true");
  // Bàn là của riêng từng nơi: không có mục xem tất cả, không xếp nơi này dưới nơi kia
  await expect(pill("Tất cả chi nhánh")).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Sửa Bàn 1", exact: true })).toHaveCount(1);
  await expect(main.getByRole("button", { name: /^Sân nhỏ/ })).toHaveCount(0);

  // Lọc sang nơi kia rồi thêm thì vào nơi đó, địa chỉ trang giữ bộ lọc
  await pill(other).click();
  await expect(page).toHaveURL(/\/quan-ly\/ban\?cn=CNT$/);
  await expect(pill(other)).toHaveAttribute("aria-pressed", "true");
  await expect(main.getByRole("button", { name: "Sửa Bàn 1", exact: true })).toHaveCount(0);
  const yard = main.getByRole("button", { name: /^Sân nhỏ/ });
  if (!(await yard.count())) {
    await main.getByRole("button", { name: "+ Thêm khu vực" }).first().click();
    const area = page.getByRole("dialog", { name: "Thêm khu vực" });
    await area.getByLabel(/^Tên khu vực/).fill("Sân nhỏ");
    await area.getByRole("button", { name: "Lưu", exact: true }).click();
  }
  await expect(yard).toBeVisible();
  await page.reload();
  await expect(yard).toBeVisible();

  // Sang trang khác từ menu thì lại là chi nhánh chính; phiên đăng nhập vẫn ở chi nhánh cũ
  await page.getByRole("link", { name: "Gọi món bằng QR", exact: true }).click();
  await expect(page).toHaveURL(/\/quan-ly\/goi-mon-qr$/);
  await expect(pill(home)).toHaveAttribute("aria-pressed", "true");
  expect((await get()).active).toBe(initial.active);

  // CRM tách hẳn khỏi màn thu ngân và bếp
  await expect(page.getByRole("link", { name: /Mở màn/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Mở màn|Đổi nơi làm việc/ })).toHaveCount(0);
});

test("Tích chi nhánh chính trong danh sách: luôn có đúng một nơi, các trang mở ra theo nơi đó", async ({
  page,
}) => {
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  const other = await secondBranch(page);
  const boxes = page.getByRole("checkbox", { name: /chi nhánh chính$/ });
  await expect(boxes.first()).toBeVisible();
  const checked = page.getByRole("checkbox", { name: /đang là chi nhánh chính$/ });
  await expect(checked).toHaveCount(1);
  const home = (await checked.getAttribute("aria-label"))!.replace(" đang là chi nhánh chính", "");
  expect(home).not.toBe(other);

  await page.getByRole("checkbox", { name: `Đặt ${other} làm chi nhánh chính` }).click();
  await expect(
    page.getByRole("checkbox", { name: `${other} đang là chi nhánh chính` }),
  ).toBeChecked();
  await expect(checked).toHaveCount(1);
  // Đang là chính thì không bỏ tích, không tắt được
  await expect(checked).toBeDisabled();
  await page.getByRole("switch", { name: "Tắt " + other }).click();
  await expect(page.getByText(/^Tích chi nhánh khác làm chi nhánh chính/).first()).toBeVisible();
  await expect(page.getByRole("switch", { name: "Tắt " + other })).toBeChecked();

  const pill = (name: string) => filter(page).getByRole("button", { name, exact: true });
  for (const path of ["/quan-ly/ban", "/quan-ly/mon", "/quan-ly/khach-hang"]) {
    await page.goto(path);
    await expect(pill(other)).toHaveAttribute("aria-pressed", "true");
  }
  // Báo cáo thì vẫn mở ra là tất cả
  await page.goto("/quan-ly/bao-cao");
  await expect(pill("Tất cả chi nhánh")).toHaveAttribute("aria-pressed", "true");
});

test("Danh sách chi nhánh: sửa, tắt, bật lại", async ({ page }) => {
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  const name = await secondBranch(page);
  const row = page.getByRole("row", { name: new RegExp(name) });
  await row.getByRole("button", { name: "Sửa" }).click();
  const dialog = page.getByRole("dialog", { name: "Sửa chi nhánh" });
  await expect(dialog.getByLabel(/^Mã/).first()).not.toBeEditable();
  await dialog.getByLabel(/^Địa chỉ/).fill("2 Phố Thử");
  await dialog.getByRole("button", { name: "Lưu", exact: true }).click();
  await expect(row).toContainText("2 Phố Thử");

  await row.getByRole("switch").click();
  const ask = page.getByRole("alertdialog", { name: `Tắt ${name}?` });
  await ask.getByRole("button", { name: "Tắt chi nhánh" }).click();
  await expect(row.getByRole("switch")).not.toBeChecked();
  await expect(row.getByRole("link", { name: "Xem số liệu " + name })).toHaveCount(0);
  // Chi nhánh đã tắt không còn trong bộ lọc
  await page.goto("/quan-ly/ban");
  await expect(page.getByRole("heading", { name: "Khu vực, bàn" })).toBeVisible();
  await expect(filter(page).getByRole("button", { name, exact: true })).toHaveCount(0);
  await page.goto("/quan-ly/chi-nhanh");
  await row.getByRole("switch").click();
  await expect(row.getByRole("switch")).toBeChecked();
  await page.goto("/quan-ly/ban");
  await expect(filter(page).getByRole("button", { name, exact: true })).toBeVisible();
});

test("Tổng quan, báo cáo cộng mọi chi nhánh thành một số, so sánh từng nơi ở trang riêng", async ({
  page,
}) => {
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  const other = await secondBranch(page);
  await page.goto("/quan-ly");
  const main = page.getByRole("main");
  await expect(main.getByText(/^2 chi nhánh cộng lại/)).toBeVisible();
  // Ngoài hàng lọc, trang không kể tên chi nhánh nào
  await expect(main.getByText(other, { exact: true })).toHaveCount(1);
  await filter(page).getByRole("button", { name: other, exact: true }).click();
  await expect(page).toHaveURL(/\/quan-ly\?cn=CNT$/);
  await expect(main.getByText(/chi nhánh cộng lại/)).toHaveCount(0);
  await filter(page).getByRole("button", { name: "Tất cả chi nhánh", exact: true }).click();
  await expect(main.getByText(/^2 chi nhánh cộng lại/)).toBeVisible();

  await page.goto("/quan-ly/bao-cao");
  await expect(main.getByText(/^2 chi nhánh cộng lại/)).toBeVisible();
  await expect(main.getByTestId("doanh-thu-bao-cao")).toBeVisible();
  await expect(main.getByText(other, { exact: true })).toHaveCount(1);

  await page.goto("/quan-ly");
  await page.getByRole("link", { name: "So sánh chi nhánh", exact: true }).click();
  const scope = main.getByLabel("Xem số liệu");
  await expect(scope).toHaveValue("all");
  const selected = (await call<Access>(page, "GET", "/api/branches")).branches.find(
    (b) => b.name === other,
  )!;
  await scope.selectOption(selected.id);
  await expect(main.getByRole("heading", { name: selected.name, exact: true })).toBeVisible();
  await expect(main.locator("table:visible tbody tr")).toHaveCount(1);
  // Trang Quản lý chỉ dùng trên máy tính (quyết định 150): thử ở màn máy tính hẹp nhất hay gặp
  await page.setViewportSize({ width: 1366, height: 768 });
  for (const tab of ["Lịch hẹn", "Tồn kho", "Nhân viên"]) {
    const button = main.getByRole("button", { name: tab, exact: true });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  }
  await scope.selectOption("all");
  await expect(main.getByRole("heading", { name: "Tất cả chi nhánh" })).toBeVisible();
});

test("Khách hàng: mở ra là chi nhánh chính, xem tất cả thì có cột chi nhánh và thêm khách phải chọn nơi", async ({
  page,
}) => {
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  const other = await secondBranch(page);
  const customer = "Khách lọc " + Date.now().toString().slice(-6);
  await page.goto("/quan-ly/khach-hang");
  const pill = (name: string) => filter(page).getByRole("button", { name, exact: true });
  await expect(pill("Tất cả chi nhánh")).toHaveAttribute("aria-pressed", "false");
  await pill("Tất cả chi nhánh").click();
  await expect(page).toHaveURL(/cn=all$/);

  // Đang xem tất cả: thêm khách phải chọn chi nhánh trước
  await page.getByRole("button", { name: "+ Thêm khách" }).click();
  await page
    .getByRole("list", { name: "Thêm vào chi nhánh nào?" })
    .getByRole("button", { name: other, exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Thêm khách" });
  await expect(dialog).toContainText(other);
  await dialog.getByLabel(/^Tên khách/).fill(customer);
  await dialog.getByLabel(/^Số điện thoại/).fill("09" + Date.now().toString().slice(-8));
  await dialog.getByRole("button", { name: "Lưu khách" }).click();
  const find = page.getByLabel("Tên, số điện thoại");
  await find.fill(customer);
  const row = page.getByRole("row", { name: new RegExp(customer) });
  await expect(row).toContainText(other);

  // Lọc chi nhánh kia thì không thấy khách này, lọc đúng nơi thì thấy
  await filter(page)
    .getByRole("button")
    .filter({ hasNotText: other })
    .filter({ hasNotText: "Tất cả chi nhánh" })
    .first()
    .click();
  await expect(page).toHaveURL(/cn=/);
  await find.fill(customer);
  await expect(row).toHaveCount(0);
  await pill(other).click();
  await expect(page).toHaveURL(/cn=CNT/);
  await find.fill(customer);
  await expect(row).toBeVisible();

  // Mở hồ sơ từ danh sách gộp: trang chi tiết tự làm việc với chi nhánh của khách
  await pill("Tất cả chi nhánh").click();
  await find.fill(customer);
  await row.getByRole("link", { name: customer }).click();
  await expect(page.getByRole("heading", { name: customer })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("tạo tại " + other);
});

test("Thu ngân chỉ thấy nơi đang trực, không vào được quản trị chi nhánh", async ({ page }) => {
  await loginWithPin(page, SEED.cashier.name, SEED.cashier.pin);
  const access = await call<Access>(page, "GET", "/api/branches");
  expect(access.branches).toHaveLength(0);
  await expect(page.getByRole("button", { name: "Đổi chi nhánh" })).toHaveCount(0);
  const response = await page.request.post("/api/admin/chi-nhanh", {
    headers: { origin: new URL(page.url()).origin },
    data: { op: "copy", dest: access.active },
  });
  expect(response.status()).toBe(403);
});
