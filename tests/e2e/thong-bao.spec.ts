import { test, expect } from "@playwright/test";
import {
  SEED,
  addProduct,
  call,
  cancelCurrentOrder,
  freeTable,
  loginWithPin,
  openPos,
  openTable,
} from "./helpers";

// Thông báo từ bếp trên thu ngân (2.5.2, T2.19): bếp bấm xong thì chuông trên thu ngân báo ngay, bấm
// "Đã mang ra" trên thông báo; bếp báo hết món rồi mở bán lại.

test("T2.19 chuông thu ngân báo món xong, đánh dấu mang ra ngay trên thông báo, báo hết món", async ({
  browser,
}) => {
  const table = "Bàn 9";
  const a = await browser.newContext();
  const b = await browser.newContext();
  const pos = await a.newPage();
  const kitchen = await b.newPage();

  await loginWithPin(kitchen, SEED.kitchen.name, SEED.kitchen.pin);
  // Một lần chạy dở có thể đã báo hết món. Chuẩn bị lại trước khi thu ngân đăng nhập.
  const dish = "Gà nướng mật ong";
  const menu = await call<{ id: string; name: string; soldOut: boolean }[]>(
    kitchen,
    "GET",
    "/api/kitchen/products",
  );
  const chicken = menu.find((item) => item.name === dish);
  if (!chicken) throw new Error("Thiếu món mẫu " + dish);
  if (chicken.soldOut) {
    await call(kitchen, "POST", "/api/menu/products/" + chicken.id + "/sold-out", {
      soldOut: false,
    });
  }
  await openPos(pos, SEED.cashier);
  await freeTable(pos, table);
  await openTable(pos, table);
  await addProduct(pos, "DEMO-M01"); // Bò lúc lắc
  await pos.getByRole("button", { name: /^Gửi bếp/ }).click();
  await expect(pos.getByText("Đã gửi bếp 1 món")).toBeVisible();

  // Mở danh sách một lần để các thông báo cũ thành đã xem
  const bell = pos.getByRole("button", { name: /^Thông báo/ });
  const panel = pos.getByRole("dialog", { name: "Thông báo" });
  await bell.click();
  await expect(panel).toBeVisible();
  await pos.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(bell).toHaveAccessibleName("Thông báo");

  const card = kitchen.getByRole("article").filter({ hasText: table }).first();
  await expect(card).toContainText("Bò lúc lắc");
  await card.getByRole("button", { name: /^Xong cả/ }).click();

  const title = `${table} · 1 Bò lúc lắc đã xong`;
  await expect(bell).toHaveAccessibleName("Thông báo, 1 mới", { timeout: 5_000 });
  await expect(pos.getByText(title)).toBeVisible(); // dòng nhắc ở góc màn hình
  await bell.click();
  const row = panel.getByRole("listitem").filter({ hasText: title }).first();
  await expect(row).toContainText("Chờ mang ra");
  await row.getByRole("button", { name: "Đã mang ra" }).click();
  await expect(row.getByRole("button", { name: "Đã mang ra" })).toHaveCount(0);
  await expect(row).toContainText("Đã mang ra");
  await expect(pos.getByTestId("vung-don")).toContainText("Đã ra món", { timeout: 5_000 });
  await panel.getByRole("button", { name: "Đóng thông báo" }).click();
  await expect(bell).toHaveAccessibleName("Thông báo");

  // Bếp báo hết món: thu ngân thấy ngay; mở bán lại thì thông báo đổi trạng thái
  await kitchen.getByRole("button", { name: /^Báo hết món/ }).click();
  const drawer = kitchen.getByRole("dialog", { name: "Báo hết món" });
  await drawer.getByPlaceholder("Tìm món…").fill("ga nuong");
  const productRow = drawer
    .locator("div:has(> button)")
    .filter({ has: kitchen.getByText(dish, { exact: true }) });
  const report = productRow.getByRole("button", { name: "Báo hết", exact: true });
  await report.click();
  const confirm = kitchen.getByRole("alertdialog", { name: "Xác nhận báo hết món" });
  await expect(confirm).toBeVisible();
  await kitchen.keyboard.press("Escape");
  await expect(confirm).toBeHidden();
  await expect(drawer).toBeVisible();
  await expect(report).toBeFocused();
  await report.click();
  await confirm.getByRole("button", { name: "Báo hết món này" }).click();
  await expect(bell).toHaveAccessibleName("Thông báo, 1 mới", { timeout: 5_000 });
  await bell.click();
  const sold = panel.getByRole("listitem").filter({ hasText: "Long báo hết Gà nướng" }).first();
  await expect(sold).toContainText("Đang hết");
  await productRow.getByRole("button", { name: "Mở lại", exact: true }).click();
  await expect(report).toBeVisible();
  await expect(sold).toContainText("Đã mở bán lại", { timeout: 5_000 });
  await expect(panel.getByText("Long mở bán lại Gà nướng mật ong").first()).toBeVisible();
  await pos.keyboard.press("Escape");
  await expect(bell).toHaveAccessibleName("Thông báo");

  await cancelCurrentOrder(pos);
  await a.close();
  await b.close();
});
