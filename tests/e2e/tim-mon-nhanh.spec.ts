import { test, expect } from "@playwright/test";
import { SEED, openPos, cancelCurrentOrder } from "./helpers";

test("Tìm ngay trên Phòng bàn, chưa có đơn vẫn xem được giá và không tự mở đơn", async ({
  page,
}) => {
  await openPos(page, SEED.cashier);
  const input = page.getByRole("combobox", { name: "Tìm món" });
  const box = page.getByRole("listbox", { name: "Kết quả tìm món" });
  await page.keyboard.press("F3");
  await expect(input).toBeFocused();
  await input.fill("bo luc");
  const beef = box.getByRole("option", { name: /Bò lúc lắc/ });
  await expect(beef).toContainText("165.000");
  await expect(beef).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText("Chọn bàn hoặc mở đơn mang về để thêm món.")).toBeVisible();
  await input.press("Enter");
  await expect(page.getByTestId("dong-nhap")).toHaveCount(0);
  await input.fill("mon khong co trong thuc don");
  await expect(page.getByText("Không tìm thấy món", { exact: true })).toBeVisible();
  await input.press("Escape");
  await expect(box).toBeHidden();
  await expect(input).toHaveValue("");
  await input.fill("bia");
  await page.getByRole("textbox", { name: "Tìm bàn" }).focus();
  await expect(box).toBeHidden();
  await expect(page.getByRole("tab", { name: "Phòng bàn" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.keyboard.press("F3");
  await expect(page.getByRole("tab", { name: "Thực đơn" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByTestId("tim-mon")).toBeFocused();
});

test("Chọn món bằng chuột, phím và mã ngay tại Phòng bàn, giữ đúng đơn khi chọn cỡ", async ({
  page,
}) => {
  await openPos(page, SEED.cashier);
  // Mở đơn riêng của bài thử, không dùng lại bàn đang có khách.
  await page.keyboard.press("F2");
  await expect(page.getByRole("tab", { name: "Thực đơn" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const order = page.getByTestId("vung-don");
  await expect(order.getByRole("button", { name: "Hủy đơn", exact: true })).toBeVisible();
  const floor = page.getByRole("tab", { name: "Phòng bàn", exact: true });
  await floor.click();
  const input = page.getByRole("combobox", { name: "Tìm món" });
  const box = page.getByRole("listbox", { name: "Kết quả tìm món" });
  const lines = order.getByTestId("dong-nhap");
  await input.fill("bo");
  await expect(box.getByRole("option").nth(1)).toBeVisible();
  await input.pressSequentially(" luc lac");
  await expect(box.getByRole("option")).toHaveCount(1);
  await box.getByRole("option", { name: /Bò lúc lắc/ }).click();
  await expect(lines).toHaveCount(1);
  await expect(order).toContainText("Bò lúc lắc");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("");
  await expect(box).toBeHidden();
  await page.keyboard.type("bia");
  const options = box.getByRole("option");
  await expect(options).toHaveCount(2);
  const second = await options.nth(1).getByText(/^Bia /).innerText();
  await input.press("ArrowDown");
  await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
  await input.press("Enter");
  await expect(lines).toHaveCount(2);
  await expect(order).toContainText(second);
  await input.fill("demo-b03");
  await input.press("Enter");
  await expect(lines).toHaveCount(3);
  await expect(order).toContainText("Nước suối");
  await input.fill("lau thai");
  await box.getByRole("option", { name: /Lẩu thái hải sản/ }).click();
  const modal = page.getByRole("dialog");
  await expect(modal).toBeVisible();
  await expect(lines).toHaveCount(3);
  await modal.getByRole("button", { name: /Lớn/ }).click();
  await modal.getByRole("button", { name: /Thêm vào đơn/ }).click();
  await expect(lines).toHaveCount(4);
  await expect(order).toContainText("Lẩu thái hải sản");
  await expect(order).toContainText("Lớn");
  await expect(floor).toHaveAttribute("aria-selected", "true");
  await cancelCurrentOrder(page);
});
