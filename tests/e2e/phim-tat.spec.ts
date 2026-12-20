import { expect, test, type Page } from "@playwright/test";
import {
  SEED,
  addProduct,
  cancelCurrentOrder,
  ensureShift,
  freeTable,
  openPos,
  openTable,
} from "./helpers";

const settings = (page: Page) => page.getByRole("dialog", { name: "Phím tắt thu ngân" });
const keyFor = (page: Page, label: string) =>
  settings(page).getByRole("combobox", { name: "Phím cho " + label, exact: true });
const save = (page: Page) => settings(page).getByRole("button", { name: "Lưu phím tắt" }).click();

test("Đổi chỗ, tắt phím, tải lại và trả về phím mặc định tại quầy", async ({ page }) => {
  await openPos(page, SEED.cashier);
  await page.keyboard.press("F1");
  const panel = settings(page);
  await expect(panel.getByRole("combobox")).toHaveCount(16);
  const menu = keyFor(page, "Tìm món"),
    tables = keyFor(page, "Tìm bàn");
  await menu.selectOption("F4");
  await expect(panel.getByRole("alert")).toContainText("Tìm bàn");
  await panel.getByRole("button", { name: "Bỏ qua" }).click();
  await expect(menu).toHaveValue("F3");
  await menu.press("F4");
  await panel.getByRole("button", { name: "Đổi chỗ" }).click();
  await expect(menu).toHaveValue("F4");
  await expect(tables).toHaveValue("F3");
  await keyFor(page, "Bán mang về").selectOption("");
  await save(page);
  await page.reload();
  await expect(page.locator('[data-ready="1"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "Bán mang về", exact: true })).not.toHaveAttribute(
    "aria-keyshortcuts",
  );
  await page.keyboard.press("F4");
  await expect(page.getByTestId("tim-mon")).toBeFocused();
  await expect(page.getByTestId("tim-mon")).toHaveAttribute("aria-keyshortcuts", "F4");
  await page.keyboard.type("?+-");
  await expect(page.getByTestId("tim-mon")).toHaveValue("?+-");
  await page.keyboard.press("F3");
  await expect(page.getByRole("textbox", { name: "Tìm bàn" })).toBeFocused();
  await page.getByRole("button", { name: "Cấu hình phím tắt" }).click();
  await expect(keyFor(page, "Bán mang về")).toHaveValue("");
  await panel.getByRole("button", { name: "Khôi phục mặc định" }).click();
  await panel.getByRole("button", { name: "Hủy", exact: true }).click();
  await page.keyboard.press("?");
  await expect(menu).toHaveValue("F4");
  await panel.getByRole("button", { name: "Khôi phục mặc định" }).click();
  await save(page);
  await page.keyboard.press("F3");
  await expect(page.getByTestId("tim-mon")).toBeFocused();
  await expect(page.getByTestId("tim-mon")).toHaveAttribute("aria-keyshortcuts", "F3");
});

test("Đổi thẻ bằng Alt+1 và Alt+2, giữ riêng phím tìm kiếm, đổi và tắt phím trên F1", async ({
  page,
}) => {
  await openPos(page, SEED.cashier);
  const floor = page.getByRole("tab", { name: "Phòng bàn", exact: true });
  const menu = page.getByRole("tab", { name: "Thực đơn", exact: true });
  await expect(floor).toHaveAttribute("aria-keyshortcuts", "Alt+1");
  await expect(menu).toHaveAttribute("aria-keyshortcuts", "Alt+2");
  await expect(floor.locator("kbd")).toHaveText("Alt+1");
  await expect(menu.locator("kbd")).toHaveText("Alt+2");

  await page.keyboard.press("Alt+2");
  await expect(menu).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("tim-mon")).not.toBeFocused();
  await page.keyboard.press("F3");
  await expect(page.getByTestId("tim-mon")).toBeFocused();
  await page.keyboard.type("12");
  await expect(page.getByTestId("tim-mon")).toHaveValue("12");
  await page.keyboard.press("Alt+1");
  await expect(floor).toHaveAttribute("aria-selected", "true");
  const search = page.getByRole("textbox", { name: "Tìm bàn" });
  await expect(search).not.toBeFocused();
  await page.keyboard.press("F4");
  await expect(search).toBeFocused();

  await page.keyboard.press("F1");
  await keyFor(page, "Thực đơn").press("Alt+1");
  await expect(settings(page).getByRole("alert")).toContainText("Phòng bàn");
  await settings(page).getByRole("button", { name: "Đổi chỗ" }).click();
  await expect(keyFor(page, "Phòng bàn")).toHaveValue("Alt+2");
  await keyFor(page, "Phòng bàn").selectOption("");
  await save(page);
  await page.reload();
  await expect(page.locator('[data-ready="1"]')).toBeVisible();
  await expect(floor).not.toHaveAttribute("aria-keyshortcuts");
  await expect(floor.locator("kbd")).toHaveCount(0);
  await expect(menu.locator("kbd")).toHaveText("Alt+1");
  await page.keyboard.press("Alt+2");
  await expect(floor).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Alt+1");
  await expect(menu).toHaveAttribute("aria-selected", "true");
  await floor.click();
  await expect(floor).toHaveAttribute("aria-selected", "true");
});

test("Phím trên đơn tôn trọng hộp thoại, chỉ gửi bếp một lần và không tự thu tiền", async ({
  page,
}) => {
  await openPos(page, SEED.cashier);
  await ensureShift(page);
  await page.reload();
  await expect(page.locator('[data-ready="1"]')).toBeVisible();
  await freeTable(page, "Bàn 7");
  await page.keyboard.press("F1");
  await keyFor(page, "Thanh toán").selectOption("Shift+F8");
  await keyFor(page, "Gửi bếp").press("Shift+F1");
  await save(page);
  await openTable(page, "Bàn 7");
  await addProduct(page, "DEMO-M01");
  await page.keyboard.press("Alt+1");
  await expect(page.getByRole("tab", { name: "Phòng bàn" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByTestId("dong-nhap")).toHaveCount(1);
  await page.keyboard.press("Alt+2");
  await expect(page.getByRole("tab", { name: "Thực đơn" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const kitchen = page.getByRole("button", { name: /^Gửi bếp/ });
  await expect(kitchen).toHaveAttribute("aria-keyshortcuts", "Shift+F1");
  await expect(page.getByTestId("nut-thanh-toan")).toHaveAttribute("aria-keyshortcuts", "Shift+F8");
  let sends = 0;
  page.on("request", (req) => {
    if (req.url().endsWith("/send") && req.method() === "POST") sends++;
  });
  for (const [key, title] of [
    ["F6", "Gắn khách hàng"],
    ["F7", "Giảm giá cả đơn và thu khác"],
    ["Shift+F4", "Thao tác bàn"],
    ["Shift+F7", "Thao tác bàn"],
  ]) {
    await page.keyboard.press(key);
    const dialog = page.getByRole("dialog", { name: title });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Alt+1");
    await expect(page.getByRole("tab", { name: "Thực đơn" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.keyboard.press("Shift+F1");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  }
  await page.locator("body").dispatchEvent("keydown", { key: "F1", shiftKey: true, repeat: true });
  await page.keyboard.press("F9");
  await expect(page.getByTestId("man-thanh-toan")).toBeHidden();
  await expect(page.getByTestId("dong-nhap")).toHaveCount(1);
  expect(sends).toBe(0);
  await page.keyboard.press("Shift+F1");
  await expect(page.getByTestId("dong-nhap")).toHaveCount(0);
  expect(sends).toBe(1);
  await page.keyboard.press("Shift+F3");
  await expect(page.getByRole("dialog", { name: "Lịch sử gửi bếp" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Shift+F8");
  const payment = page.getByTestId("man-thanh-toan");
  await expect(payment).toBeVisible();
  await page.keyboard.press("Shift+F8");
  await expect(payment.getByTestId("con-phai-thu")).toHaveText("165.000đ");
  await page.keyboard.press("Escape");
  await expect(payment).toBeHidden();
  await cancelCurrentOrder(page);
});
