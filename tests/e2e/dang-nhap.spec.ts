import { test, expect } from "@playwright/test";
import { SEED, loginWithPassword, loginWithPin, expectNoAccess } from "./helpers";

// T0.13 Luồng: đăng nhập thu ngân thấy đúng menu; đăng nhập bếp không vào được trang quản lý.

test("thu ngân đăng nhập bằng PIN vào màn thu ngân, không thấy menu quản trị", async ({ page }) => {
  await loginWithPin(page, SEED.cashier.name, SEED.cashier.pin);
  await expect(page).toHaveURL(/\/thu-ngan/);
  await expect(page.locator("[data-ready='1']")).toBeVisible();
  await page.locator(".pos-bar").getByRole("button", { name: /Mai/ }).click();
  await expect(page.getByRole("button", { name: "Đăng xuất" })).toBeVisible();
  await expect(page.locator('a[href^="/quan-ly"]')).toHaveCount(0);
  await expect(page.locator('a[href="/phieu-luong"]')).toHaveCount(0);
  for (const path of [
    "/quan-ly",
    "/quan-ly/dat-ban",
    "/quan-ly/hoa-don?tab=ca",
    "/quan-ly/nguoi-dung",
    "/bep",
    "/phieu-luong",
  ]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/thu-ngan$/);
    await expect(page.getByRole("tab", { name: "Phòng bàn" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Menu quản lý" })).toHaveCount(0);
  }
  for (const path of ["/api/admin/tables", "/api/reports/shifts", "/api/invoices", "/api/shifts"]) {
    expect((await page.request.get(path)).status(), path).toBe(403);
  }
  expect((await page.request.get("/api/pos/floor")).status()).toBe(200);
  expect((await page.request.get("/api/shifts/current")).status()).toBe(200);
});

test("Quản lý vào POS, có lịch hẹn và điều hành ca, không vào trang quản trị", async ({ page }) => {
  await loginWithPin(page, SEED.manager.name, SEED.manager.pin);
  await expect(page).toHaveURL(/\/thu-ngan$/);
  await expect(page.getByRole("button", { name: "Điều hành ca" })).toBeVisible();
  await page.locator("[data-ready='1']").waitFor();
  await page.getByRole("button", { name: "Lịch hẹn", exact: true }).click();
  await page.getByRole("button", { name: "+ Tạo lịch hẹn" }).click();
  await expect(page.getByRole("dialog", { name: "Tạo lịch hẹn", exact: true })).toBeVisible();
  for (const path of [
    "/quan-ly/dat-ban",
    "/quan-ly",
    "/quan-ly/lich-lam-viec",
    "/quan-ly/bao-cao",
    "/bep",
  ]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/thu-ngan$/);
  }
  await page.locator("[data-ready='1']").waitFor();
  await page.locator(".pos-bar").getByRole("button", { name: /Hòa/ }).click();
  await expect(page.locator('a[href^="/quan-ly"]')).toHaveCount(0);
  for (const path of [
    "/api/reports/shifts",
    "/api/admin/staff",
    "/api/admin/settings",
    "/api/admin/tables",
    "/api/invoices",
  ])
    expect((await page.request.get(path)).status()).toBe(403);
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

test("Web ẩn tài khoản Phục vụ và không cho dùng phiên của app ở quầy", async ({ page }) => {
  await page.goto("/dang-nhap");
  await expect(page.getByLabel("Tên đăng nhập")).toBeVisible();
  await expect(page.getByRole("button", { name: /Mai/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: new RegExp(SEED.waiter.name) })).toHaveCount(0);
  const data = { username: "tuan", secret: SEED.waiter.pin };
  const web = await page.request.post("/api/auth/login", { data });
  expect(web.status()).toBe(403);
  const inBrowser = await page.evaluate(
    async (body) =>
      (
        await fetch("/api/auth/login", {
          method: "POST",
          headers: { "content-type": "application/json", "x-client": "app" },
          body: JSON.stringify(body),
        })
      ).status,
    data,
  );
  expect(inBrowser).toBe(403);

  // Mô phỏng Flutter không dùng cookie. Lệnh API của app không đăng nhập trang web dùng chung trình duyệt.
  const app = await page.request.post("/api/auth/login", { data, headers: { "x-client": "app" } });
  expect(app.status()).toBe(200);
  expect(app.headers()["set-cookie"]).toBeUndefined();
  const { token, home } = await app.json();
  expect(home).toBe("/phuc-vu");
  const headers = { authorization: "Bearer " + token };
  expect((await page.request.get("/api/pos/floor", { headers })).status()).toBe(200);
  await page.goto("/thu-ngan");
  await expect(page).toHaveURL(/\/dang-nhap/);
  await page.context().addCookies([{ url: page.url(), name: "poscrm_sid", value: token }]);
  await page.goto("/thu-ngan");
  await expect(page).toHaveURL(/\/dang-nhap/);
  expect((await page.request.post("/api/auth/logout", { headers })).status()).toBe(200);
});

test("sai PIN báo lỗi và vẫn ở màn đăng nhập", async ({ page }) => {
  await page.goto("/dang-nhap");
  await page.getByLabel("Tên đăng nhập").fill("mai");
  await page.getByLabel("Mật khẩu hoặc mã PIN").fill("9999");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page.getByText(/PIN không đúng|không đúng/i).first()).toBeVisible();
  await expect(page).toHaveURL(/\/dang-nhap/);
  // Đăng nhập đúng ngay sau đó để xóa đếm sai.
  await loginWithPin(page, SEED.cashier.name, SEED.cashier.pin);
});

test("Màn khóa chỉ sau khi đăng nhập, thu hồi phiên cũ, đổi người và vào đúng màn", async ({
  page,
}) => {
  await page.goto("/khoa-man-hinh");
  await expect(page).toHaveURL(/\/dang-nhap$/);
  await loginWithPin(page, SEED.cashier.name, SEED.cashier.pin);
  await page.locator("[data-ready='1']").waitFor();
  const oldCookie = (await page.context().cookies()).find((c) => c.name === "poscrm_sid")!;
  const second = await page.context().newPage();
  await second.goto("/thu-ngan");
  await second.locator("[data-ready='1']").waitFor();
  await page.locator(".pos-bar").getByRole("button", { name: /Mai/ }).click();
  await page.getByRole("button", { name: /Khóa màn hình/ }).click();
  await expect(page).toHaveURL(/\/khoa-man-hinh$/);
  await expect(second).toHaveURL(/\/khoa-man-hinh$/);
  await second.close();
  await expect(page.getByRole("heading", { name: "Màn hình đã khóa" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Mai/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /Tuấn/ })).toHaveCount(0);
  expect(
    (
      await page.request.get("/api/auth/me", {
        headers: { authorization: "Bearer " + oldCookie.value },
      })
    ).status(),
  ).toBe(401);
  await page.getByRole("button", { name: /Long/ }).click();
  for (const d of SEED.kitchen.pin.slice(0, 3))
    await page.getByRole("button", { name: d, exact: true }).click();
  await expect(page).toHaveURL(/\/khoa-man-hinh$/);
  await page.getByRole("button", { name: SEED.kitchen.pin[3], exact: true }).click();
  await expect(page).toHaveURL(/\/bep$/);
  await page.getByRole("button", { name: "Khóa màn hình" }).click();
  await expect(page.getByRole("button", { name: /Long/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /Minh/ }).click();
  await page.getByLabel("Mật khẩu", { exact: true }).fill(SEED.owner.password);
  await page.getByRole("button", { name: "Mở khóa" }).click();
  await expect(page).toHaveURL(/\/quan-ly$/);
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

test("Phản hồi hết phiên từ bếp không chuyển hướng khi đang khóa màn hình", async ({ page }) => {
  let release!: () => void;
  const closing = new Promise<void>((resolve) => {
    release = resolve;
  });
  const load = page.waitForRequest("**/api/kitchen");
  await page.route("**/api/kitchen", async (route) => {
    await closing;
    await route.fulfill({
      status: 401,
      json: { error: { code: "UNAUTHORIZED", message: "Đã khóa" } },
    });
  });
  await page.route("**/api/auth/logout?lock=1", async (route) => {
    const sent = page.waitForEvent("requestfinished", (r) => r.url().endsWith("/api/kitchen"));
    release();
    await sent;
    await route.continue();
  });
  await loginWithPin(page, SEED.kitchen.name, SEED.kitchen.pin);
  await load;
  await page.getByRole("button", { name: "Khóa màn hình" }).click();
  await expect(page).toHaveURL(/\/khoa-man-hinh$/);
  await expect(page.getByRole("button", { name: /Long/ })).toHaveAttribute("aria-pressed", "true");
});
