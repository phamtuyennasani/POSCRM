import { test, expect } from "@playwright/test";
import {
  SEED,
  addProduct,
  cancelCurrentOrder,
  freeTable,
  loginWithPin,
  openPos,
  openTable,
} from "./helpers";

// Màn hình bếp (2.3): thu ngân gửi bếp, màn bếp hiện ngay (M2.3); bếp báo xong một suất, thu ngân
// thấy đúng trạng thái mà không phải tải lại (T2.7).

test("T2.7 bếp báo xong từng suất, thu ngân thấy ngay; màn bếp nhận món trong 2 giây", async ({
  browser,
}) => {
  const table = "Bàn 10";
  const a = await browser.newContext();
  const b = await browser.newContext();
  const pos = await a.newPage();
  const kitchen = await b.newPage();

  await loginWithPin(kitchen, SEED.kitchen.name, SEED.kitchen.pin);
  await expect(kitchen).toHaveURL(/\/bep/);
  await expect(kitchen.getByRole("group", { name: "Cách xem" })).toBeVisible();

  await openPos(pos, SEED.cashier);
  await freeTable(pos, table);
  await openTable(pos, table);
  await addProduct(pos, "DEMO-M01"); // Bò lúc lắc
  await pos.getByTestId("mon-DEMO-M01").click(); // cùng món nháp thì cộng số lượng: 2 phần
  await pos.getByRole("button", { name: /^Gửi bếp/ }).click();
  await expect(pos.getByText("Đã gửi bếp 1 món")).toBeVisible();

  // Màn bếp hiện bàn vừa gửi trong vòng 2 giây, không cần tải lại
  const card = kitchen.getByRole("article").filter({ hasText: table }).first();
  await expect(card).toBeVisible({ timeout: 2_000 });
  await expect(card).toContainText("Bò lúc lắc");
  await kitchen.getByRole("combobox", { name: "Lọc theo bàn" }).selectOption(table);

  await card.getByRole("button", { name: "Xong 1 suất" }).click();
  await expect(pos.getByTestId("vung-don")).toContainText("Đang làm · xong 1/2", {
    timeout: 5_000,
  });
  await card.getByRole("button", { name: /^Xong cả/ }).click();
  await expect(pos.getByTestId("vung-don")).toContainText("Xong · chờ mang ra", {
    timeout: 5_000,
  });

  const ready = kitchen.getByRole("complementary", { name: "Chờ mang ra" });
  await expect(ready).toContainText(table);
  await ready.getByRole("button", { name: "Đã mang ra" }).click();
  await expect(pos.getByTestId("vung-don")).toContainText("Đã ra món", { timeout: 5_000 });
  await expect(ready).not.toContainText(table);

  await cancelCurrentOrder(pos);
  // Hủy đơn đã gửi bếp: màn bếp hiện báo hủy
  await expect(kitchen.getByRole("alert").filter({ hasText: table }).first()).toBeVisible({
    timeout: 5_000,
  });
  await a.close();
  await b.close();
});
