import { test, expect } from "@playwright/test";
import {
  SEED,
  loginWithPassword,
  openPos,
  call,
  freeTable,
  openTable,
  cancelCurrentOrder,
} from "./helpers";

test("GĐ6 · tạo dịch vụ và điều khiển đồng hồ ngay tại quầy", async ({ page, browser }) => {
  test.setTimeout(90000);
  const name = "Phòng tập " + Date.now().toString().slice(-7);
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  await page.goto("/quan-ly/dich-vu");
  await page.getByRole("button", { name: "Tạo dịch vụ tính giờ" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator('input[name="name"]').fill(name);
  await dialog.locator('input[name="hourly"]').fill("60000");
  await dialog.getByRole("button", { name: "Lưu", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  const pos = await browser.newPage();
  try {
    await openPos(pos, SEED.cashier);
    await freeTable(pos, "Bàn 12");
    await openTable(pos, "Bàn 12");
    await pos.getByTestId("tim-mon").fill(name);
    await pos.getByTestId("tim-mon").press("Enter");
    const panel = pos.getByTestId("vung-don");
    await expect(panel.getByRole("button", { name: "Tạm dừng", exact: true })).toBeVisible();
    await panel.getByRole("button", { name: "Tạm dừng", exact: true }).click();
    await expect(panel).toContainText("Đã dừng");
    await panel.getByRole("button", { name: "Tiếp tục", exact: true }).click();
    await expect(panel.getByRole("button", { name: "Tạm dừng", exact: true })).toBeVisible();
    await cancelCurrentOrder(pos);
  } finally {
    await pos.close();
  }
});
test("GĐ6 · xem các màn quản lý, hỏi số liệu và giới hạn trang đặt món nội bộ", async ({
  page,
  browser,
}) => {
  test.setTimeout(90000);
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  for (const [path, title] of [
    ["ban-dich", "Bản dịch thực đơn"],
    ["ngoai-te", "Ngoại tệ"],
    ["tem-can", "Tem cân và đóng gói"],
    ["chi-nhanh", "Chi nhánh"],
    ["tro-ly", "Trợ lý số liệu"],
  ]) {
    await page.goto("/quan-ly/" + path);
    await expect(page.getByRole("heading", { name: title, exact: true }).first()).toBeVisible();
    if (path === "tem-can") {
      const label = page.locator("#label-print");
      await expect(label).toContainText("1350 g");
      await expect(label).toContainText("135.000");
      await expect(label.getByRole("img")).toHaveAttribute("aria-label", /^211234501350[0-9]$/);
    }
  }
  await page.getByRole("button", { name: "Doanh thu", exact: true }).click();
  await page.getByRole("button", { name: "Xem câu trả lời" }).click();
  await expect(page.getByRole("heading", { name: "Doanh thu", exact: true })).toBeVisible();
  const guest = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const config = {
    enabled: true,
    pause: false,
    start: "00:00",
    end: "00:00",
    intro: "Quán thử trong mạng nội bộ",
  };
  try {
    await call(page, "POST", "/api/admin/dat-mon", config);
    await guest.goto("/dat-mon?cn=CN1");
    await expect(guest.getByText(config.intro)).toBeVisible();
    await expect(guest.getByPlaceholder("Tìm món")).toBeVisible();
    expect(
      await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBeTruthy();
    expect((await guest.request.get("/api/pos/online")).status()).toBe(401);
    await call(page, "POST", "/api/admin/dat-mon", { ...config, pause: true });
    await guest.reload();
    await expect(guest.getByText(/Tạm ngưng nhận đơn/)).toBeVisible();
  } finally {
    await call(page, "POST", "/api/admin/dat-mon", { ...config, enabled: false, intro: "" });
    await guest.close();
  }
});

test("GĐ6 · khách gửi món từ điện thoại, thu ngân xác minh và từ chối có lý do", async ({
  page,
  browser,
}) => {
  test.setTimeout(90000);
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  const config = {
    enabled: true,
    pause: false,
    start: "00:00",
    end: "00:00",
    intro: "Đặt món thử",
  };
  const phone = "09" + Date.now().toString().slice(-8);
  const guest = await browser.newPage({
    viewport: { width: 390, height: 844 },
    timezoneId: "Asia/Ho_Chi_Minh",
  });
  try {
    await call(page, "POST", "/api/admin/dat-mon", config);
    await page.goto("/thu-ngan");
    await guest.goto("/dat-mon?cn=CN1");
    await guest.getByPlaceholder("Tìm món").fill("Bo luc lac");
    await guest
      .getByRole("button", { name: /Bò lúc lắc/ })
      .first()
      .click();
    await guest.getByRole("button", { name: "Thêm vào giỏ" }).click();
    await guest.getByRole("button", { name: /Xem giỏ hàng/ }).click();
    await guest
      .locator('input[name="at"]')
      .fill(new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 16));
    await guest.locator('input[name="name"]').fill("Khách thử");
    await guest.locator('input[name="phone"]').fill(phone);
    await guest.getByRole("button", { name: "Gửi yêu cầu đặt món" }).click();
    await expect(guest.getByText("Chờ xác nhận điện thoại")).toBeVisible();
    await page.getByRole("button", { name: "Đơn online", exact: true }).click();
    const row = page.getByRole("dialog").locator("section").filter({ hasText: phone });
    await expect(row).toContainText("đọc mã", { timeout: 10000 });
    const pin = await row.locator("strong").innerText();
    await guest.locator('input[name="pin"]').fill(pin);
    await guest.getByRole("button", { name: "Xác nhận", exact: true }).click();
    await expect(row.getByPlaceholder("Lý do từ chối")).toBeVisible({ timeout: 10000 });
    await row.getByPlaceholder("Lý do từ chối").fill("Bếp tạm nghỉ");
    await row.getByRole("button", { name: "Từ chối", exact: true }).click();
    await expect(guest.getByText("Bếp tạm nghỉ")).toBeVisible({ timeout: 12000 });
  } finally {
    await call(page, "POST", "/api/admin/dat-mon", { ...config, enabled: false, intro: "" });
    await guest.close();
  }
});
