import { test, expect } from "@playwright/test";
import { SEED, call, loginWithPassword, loginWithPin } from "./helpers";

type Access = { active: string; branches: { id: string; name: string }[] };

test("Admin lọc báo cáo độc lập với nơi làm việc, chỉ đổi phiên khi xác nhận", async ({ page }) => {
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  const get = () => call<Access>(page, "GET", "/api/branches");
  const initial = await get();
  const other = initial.branches.find((b) => b.id !== initial.active);
  const selected = other ?? initial.branches[0];
  await page.getByRole("link", { name: "Tất cả chi nhánh", exact: true }).click();
  const main = page.getByRole("main");
  const scope = main.getByLabel("Xem số liệu");
  await expect(scope).toHaveValue("all");
  await scope.selectOption(selected.id);
  await expect(main.getByRole("heading", { name: selected.name, exact: true })).toBeVisible();
  await expect(main.locator("table:visible tbody tr")).toHaveCount(1);
  expect((await get()).active).toBe(initial.active);
  await page.setViewportSize({ width: 390, height: 820 });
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
  if (other) {
    await main.getByRole("button", { name: "Đổi nơi làm việc" }).click();
    const modal = page.getByRole("dialog");
    await modal.getByLabel("Nơi làm việc").selectOption(other.id);
    await modal.getByLabel("Mã PIN hoặc mật khẩu của bạn").fill(SEED.owner.password);
    await modal.getByRole("button", { name: "Đổi chi nhánh", exact: true }).click();
    await expect(page).toHaveURL(/\/quan-ly$/);
    expect((await get()).active).toBe(other.id);
  }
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
