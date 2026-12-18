import { test, expect, type Page } from "@playwright/test";
import {
  SEED,
  addProduct,
  cancelCurrentOrder,
  freeTable,
  loginWithPassword,
  openPos,
  openTable,
} from "./helpers";

// Kênh bán, bảng giá (2.6, T2.9, T2.20): quản lý tạo bảng giá cho một khu, thu ngân thấy giá mới ngay;
// đổi bảng giá của đơn và sửa giá niêm yết cần quản lý duyệt. Dùng khu Sân vườn, bài khác không dùng.

const AREA = "Sân vườn";

/** Xóa bảng giá thử còn lại từ lần chạy hỏng trước. */
async function removeList(page: Page, name: string) {
  const { lists } = (await (await page.request.get("/api/admin/price-lists")).json()) as {
    lists: { id: string; name: string }[];
  };
  for (const l of lists.filter((x) => x.name === name))
    await page.request.delete(`/api/admin/price-lists/${l.id}`, {
      headers: { origin: new URL(page.url()).origin },
    });
}

async function approve(page: Page) {
  const pin = page.getByRole("dialog", { name: "Cần quản lý duyệt" });
  await expect(pin).toBeVisible();
  for (const d of SEED.manager.pin) await pin.getByRole("button", { name: d, exact: true }).click();
  await expect(pin).toHaveCount(0);
}

test("T2.9, T2.20 bảng giá tự áp theo khu, đổi bảng giá và sửa giá niêm yết phải có PIN quản lý", async ({
  browser,
}) => {
  const name = "Bảng thử luồng";
  const a = await browser.newContext();
  const b = await browser.newContext();
  const admin = await a.newPage();
  const pos = await b.newPage();

  await loginWithPassword(admin, SEED.owner.name, SEED.owner.password);
  await admin.goto("/quan-ly/bang-gia");
  await removeList(admin, name);
  await admin.reload();

  await openPos(pos, SEED.cashier);
  const table = "S1";
  await freeTable(pos, table);
  await openTable(pos, table);
  const order = pos.getByTestId("vung-don");
  const product = pos.getByTestId("mon-DEMO-M01"); // Bò lúc lắc
  const listed = Number((await product.innerText()).match(/\d{2,3}\.\d{3}/)![0].replace(".", ""));
  const money = (n: number) => n.toLocaleString("vi-VN");
  await addProduct(pos, "DEMO-M01");
  await expect(order).toContainText(money(listed));

  // Quản lý tạo bảng giảm 10% cho khu Sân vườn
  await admin.getByTestId("them-bang-gia").click();
  await admin.getByTestId("ten-bang-gia").fill(name);
  await admin.getByRole("button", { name: AREA, exact: true }).click();
  await admin.getByTestId("cong-thuc-muc").fill("10");
  await admin.getByLabel("Tìm món").fill("bo luc lac");
  await admin.getByTestId("ap-cong-thuc").click();
  await admin.getByTestId("luu-bang").click();
  await expect(admin.getByText("Đã lưu bảng giá").first()).toBeVisible();
  await expect(admin.getByTestId("ds-bang-gia")).toContainText(name);

  // Thu ngân đang mở đơn thấy giá mới ngay, món đã gọi giữ giá cũ
  const sale = Math.round((listed * 0.9) / 1000) * 1000;
  await expect(product).toContainText(money(sale), { timeout: 8_000 });
  await expect(pos.getByTestId("nut-bang-gia")).toContainText(name);
  await product.click();
  await expect(pos.getByTestId("dong-nhap")).toHaveCount(2);
  await expect(order).toContainText(money(listed + sale));

  // Về giá niêm yết: đổi giá nên quản lý duyệt
  await pos.getByTestId("nut-bang-gia").click();
  const dialog = pos.getByRole("dialog", { name: "Bảng giá của đơn" });
  await dialog.getByRole("radio", { name: /^Giá niêm yết/ }).click();
  await expect(dialog.getByTestId("tien-hang-moi")).toContainText(money(listed * 2));
  await dialog.getByTestId("luu-bang-gia").click();
  await approve(pos);
  await expect(dialog).toHaveCount(0);
  await expect(pos.getByTestId("nut-bang-gia")).toContainText("Giá niêm yết");
  await expect(order).toContainText(money(listed * 2));

  // Sửa giá niêm yết từ thu ngân, rồi trả lại giá cũ
  for (const price of [listed + 5000, listed]) {
    await pos.getByRole("button", { name: /Mai/ }).first().click();
    await pos.getByTestId("sua-gia-niem-yet").click();
    const edit = pos.getByRole("dialog", { name: /^Sửa giá niêm yết/ });
    await edit.getByPlaceholder("Tìm món cần sửa giá").fill("bo luc lac");
    await edit.getByRole("button", { name: /Bò lúc lắc/ }).click();
    await edit.getByLabel(/^Giá mới/).fill(String(price));
    await edit.getByTestId("luu-gia-niem-yet").click();
    await approve(pos);
    await expect(edit).toHaveCount(0);
    await expect(product).toContainText(money(price));
  }
  // Món đã gọi không đổi theo
  await expect(order).toContainText(money(listed * 2));

  await cancelCurrentOrder(pos);
  await removeList(admin, name);
  await a.close();
  await b.close();
});
