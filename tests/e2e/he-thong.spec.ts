import { test, expect } from "@playwright/test";
import { SEED, loginWithPassword } from "./helpers";

// Luồng quản trị GĐ0: cập nhật tức thời giữa hai máy (0.7.3), in thử qua hàng đợi (0.9.4),
// đổi cài đặt có trong nhật ký (0.4.2, 0.4.3).

test("bấm ở máy này, máy kia thấy ngay", async ({ browser }) => {
  const a = await browser.newContext();
  const b = await browser.newContext();
  const pa = await a.newPage();
  const pb = await b.newPage();
  await loginWithPassword(pa, SEED.owner.name, SEED.owner.password);
  await loginWithPassword(pb, SEED.owner.name, SEED.owner.password);
  for (const p of [pa, pb]) {
    await p.goto("/quan-ly/he-thong");
    await p.getByRole("tab", { name: "Kết nối, thiết bị" }).click();
    await expect(p.getByText("Đang kết nối", { exact: true })).toBeVisible();
  }
  await pa.getByRole("button", { name: "Gửi tín hiệu thử" }).click();
  await expect(pb.getByText(/gửi lúc .* nhận sau/)).toBeVisible({ timeout: 2_000 });
  await a.close();
  await b.close();
});

test("in thử ra máy in thử, việc in xong trong hàng đợi", async ({ page }) => {
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  await page.goto("/quan-ly/khu-che-bien");
  await page.getByRole("button", { name: "In thử", exact: true }).first().click();
  await expect(page.getByText(/Đã gửi lệnh in thử/)).toBeVisible();
  await page.goto("/quan-ly/he-thong");
  await expect(page.locator("tbody tr").first()).toContainText(/In thử/);
  await expect(page.locator("tbody tr").first()).toContainText(/Xong/, { timeout: 15_000 });
});

test("đổi số điện thoại quán, nhật ký ghi trước và sau", async ({ page }) => {
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  await page.goto("/quan-ly/cai-dat");
  const phone = page.getByPlaceholder("Số điện thoại");
  const old = await phone.inputValue();
  const value = `0901${String(Date.now()).slice(-6)}`;
  await phone.fill(value);
  await page.getByRole("button", { name: "Lưu", exact: true }).click();
  await expect(page.getByText("Đã lưu cài đặt")).toBeVisible();
  await page.goto("/quan-ly/nhat-ky");
  const row = page.locator("tbody tr", { hasText: "Đổi cài đặt" }).first();
  await expect(row).toContainText(value);
  // Trả lại giá trị cũ cho dữ liệu mẫu.
  await page.request.put("/api/admin/settings", { data: { "store.phone": old } });
});
