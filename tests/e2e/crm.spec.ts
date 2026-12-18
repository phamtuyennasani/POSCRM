import { test, expect } from "@playwright/test";
import { SEED, ensureShift, loginWithPassword } from "./helpers";

test("CRM · tạo khách và mã, nhận bàn đặt trước, trừ cọc rồi thu phần còn lại", async ({
  page,
}) => {
  test.setTimeout(120000);
  page.setDefaultTimeout(12000);
  const suffix = String(Date.now()).slice(-8);
  const phone = "09" + suffix,
    name = "Khách thử " + suffix,
    code = "CRM" + suffix;
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  await ensureShift(page);
  await page.goto("/quan-ly/khach-hang");
  await button("+ Thêm khách").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Tên khách").fill(name);
  await dialog.getByLabel("Số điện thoại").fill(phone);
  await dialog.getByLabel("Ghi chú cho thu ngân").fill("Ít đá");
  await button("Lưu khách").click();
  await expect(dialog).toBeHidden();
  await page.getByPlaceholder("Tên, số điện thoại").fill(phone);
  await page.getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  const detail = page.url();
  await page.goto("/quan-ly/tich-diem");
  await expect(page.getByRole("heading", { name: "Hạng thành viên", exact: true })).toBeVisible();
  await page.goto("/quan-ly/khuyen-mai");
  await button("+ Tạo khuyến mại").click();
  await page.getByLabel("Tên chương trình").fill(code);
  await page.getByText("Chỉ áp dụng khi nhập mã khuyến mại", { exact: true }).click();
  await page.getByLabel("Mã nhập tay").fill(code);
  await button("Lưu và chạy").click();
  await expect(page.getByRole("row").filter({ hasText: code })).toBeVisible();
  await page.goto("/quan-ly/dat-ban");
  await button("+ Phiếu đặt").click();
  await dialog.getByPlaceholder("Tên, số điện thoại").fill(phone);
  await dialog.getByRole("button", { name: new RegExp(phone) }).click();
  const table = dialog.getByRole("combobox", { name: "Bàn", exact: true });
  const option = await table.getByRole("option", { name: /^Bàn 11 ·/ }).getAttribute("value");
  await table.selectOption(option!);
  await dialog.getByLabel("Đã nhận cọc (đ)").fill("10000");
  await dialog
    .getByRole("combobox", { name: "Món đặt trước" })
    .selectOption({ label: "Bia Tiger" });
  await button("Tạo phiếu đặt").click();
  const slip = page.locator("#booking-slip");
  await expect(slip).toContainText(phone);
  await expect(slip).toContainText("10.000");
  await page.emulateMedia({ media: "print" });
  await expect(slip).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Menu quản lý", includeHidden: true }),
  ).toBeHidden();
  for (const format of ["A4", "A5"] as const) {
    const pdf = await page.pdf({ format });
    expect(pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
  }
  await page.emulateMedia({ media: "screen" });
  await button("Nhận bàn").click();
  await expect(page.getByTestId("vung-don")).toContainText("Bia Tiger");
  await page.getByTestId("nut-thanh-toan").click();
  await expect(page.getByTestId("man-thanh-toan")).toContainText("Ít đá");
  await button("Khuyến mại, mã giảm giá").click();
  await dialog.getByPlaceholder("Nhập mã khách cung cấp").fill(code);
  await button("Áp dụng").click();
  await expect(page.getByRole("dialog", { name: "Khuyến mại và mã giảm giá" })).toBeHidden();
  await expect(page.getByTestId("man-thanh-toan")).toContainText(code);
  const afterDeposit = await page.getByTestId("con-phai-thu").innerText();
  await page.getByRole("button", { name: /^Trừ tiền cọc/ }).click();
  await expect(page.getByTestId("cac-khoan-thu")).toContainText("10.000");
  await expect(page.getByTestId("con-phai-thu")).toHaveText(afterDeposit);
  await page.getByTestId("nut-thu-tien").click();
  await expect(page.getByTestId("da-thu-du")).toBeVisible();
  await page.goto(detail);
  await expect(page.getByText("Bia Tiger").first()).toBeVisible();
});
