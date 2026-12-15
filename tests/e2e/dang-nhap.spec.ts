import { test, expect } from "@playwright/test";
import { SEED, loginWithPassword, loginWithPin, expectNoAccess } from "./helpers";

// T0.13 Luồng: đăng nhập thu ngân thấy đúng menu; đăng nhập bếp không vào được trang quản lý.

test("thu ngân đăng nhập bằng PIN vào màn thu ngân, không thấy menu quản trị", async ({ page }) => {
  await loginWithPin(page, SEED.cashier.name, SEED.cashier.pin);
  await expect(page).toHaveURL(/\/thu-ngan/);
  // Thu ngân chỉ được xem báo cáo của mình: trang quản lý không có mục người dùng, vai trò, cài đặt.
  await page.goto("/quan-ly");
  const nav = page.locator("aside");
  await expect(nav.getByText("Tổng quan")).toBeVisible();
  await expect(nav.getByText("Người dùng")).toHaveCount(0);
  await expect(nav.getByText("Vai trò, quyền")).toHaveCount(0);
  await expect(nav.getByText("Cài đặt chung")).toHaveCount(0);
  await page.goto("/quan-ly/nguoi-dung");
  await expectNoAccess(page);
});

test("bếp đăng nhập không vào được trang quản lý", async ({ page }) => {
  await loginWithPin(page, SEED.kitchen.name, SEED.kitchen.pin);
  await expect(page).toHaveURL(/\/bep/);
  await page.goto("/quan-ly");
  await expectNoAccess(page);
  await page.goto("/quan-ly/cai-dat");
  await expectNoAccess(page);
});

test("bếp gọi thẳng API quản trị bị chặn", async ({ page }) => {
  await loginWithPin(page, SEED.kitchen.name, SEED.kitchen.pin);
  const res = await page.request.get("/api/admin/users");
  expect(res.status()).toBe(403);
  const body = await res.json();
  expect(body.error.code).toBe("FORBIDDEN");
});

test("sai PIN báo lỗi và vẫn ở màn đăng nhập", async ({ page }) => {
  await page.goto("/dang-nhap");
  await page
    .getByRole("button", { name: new RegExp(SEED.waiter.name) })
    .first()
    .click();
  for (const d of "9999") await page.getByRole("button", { name: d, exact: true }).click();
  await expect(page.getByText(/PIN không đúng|không đúng/i).first()).toBeVisible();
  await expect(page).toHaveURL(/\/dang-nhap/);
  // Đăng nhập đúng ngay sau đó để xóa đếm sai.
  await loginWithPin(page, SEED.waiter.name, SEED.waiter.pin);
});

test("mã PIN chỉ nhận 4 số, đủ 4 số thì tự đăng nhập", async ({ page }) => {
  await page.goto("/dang-nhap");
  await page
    .getByRole("button", { name: new RegExp(SEED.manager.name) })
    .first()
    .click();
  // Ba số đầu: bốn chấm, ba chấm tô; số thứ tư đúng PIN thì vào luôn, không có chỗ cho số thứ năm.
  for (const d of SEED.manager.pin.slice(0, 3))
    await page.getByRole("button", { name: d, exact: true }).click();
  await expect(page).toHaveURL(/\/dang-nhap/);
  await page.getByRole("button", { name: SEED.manager.pin[3], exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/dang-nhap"));
});

test("chủ quán đăng nhập bằng mật khẩu, mở được các trang quản lý", async ({ page }) => {
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  await expect(page).toHaveURL(/\/quan-ly/);
  const pages: [string, RegExp][] = [
    ["/quan-ly", /Tổng quan/],
    ["/quan-ly/hoa-don", /Hóa đơn và ca/],
    ["/quan-ly/bao-cao", /Báo cáo/],
    ["/quan-ly/nguoi-dung", /Người dùng/],
    ["/quan-ly/vai-tro", /Vai trò/],
    ["/quan-ly/nhat-ky", /Nhật ký/],
    ["/quan-ly/cai-dat", /Cài đặt/],
    ["/quan-ly/he-thong", /Hàng đợi|Hệ thống/],
    ["/quan-ly/khu-che-bien", /Khu chế biến/],
  ];
  for (const [url, title] of pages) {
    await page.goto(url);
    await expect(page.locator("main h1").first()).toHaveText(title);
    if (process.env.E2E_SHOTS) {
      await page.waitForTimeout(1000);
      await page.screenshot({
        path: `${process.env.E2E_SHOTS}/${url.replaceAll("/", "_") || "_"}.png`,
        fullPage: true,
      });
    }
  }
});
