import { expect, test, type Page } from "@playwright/test";
import {
  addProduct,
  call,
  ensureShift,
  freeTable,
  loginWithPassword,
  openPos,
  openTable,
  SEED,
} from "./helpers";

// T8.0.2: bật tắt phiếu bếp và in hóa đơn, tạm tính bằng hộp thoại của trình duyệt (KE-HOACH quyết định 114).

interface Printed {
  title: string;
  pages: number;
  widthMm: number;
  screenText: string;
}

/** Thay hộp thoại in bằng sổ ghi: mỗi lần in lưu lại đúng nội dung khung được in. */
async function recordPrints(page: Page) {
  await page.addInitScript(() => {
    window.print = () => {
      const top = window.top as unknown as { printed?: unknown[] };
      const images = [...document.images];
      (top.printed ??= []).push({
        title: document.title,
        pages: images.filter((i) => i.complete && i.naturalWidth > 0).length,
        widthMm: Math.round((parseFloat(getComputedStyle(images[0]).width) / 96) * 25.4),
        screenText: document.body.innerText,
      });
    };
  });
}
const prints = (page: Page) =>
  page.evaluate(() => (window as unknown as { printed?: unknown[] }).printed ?? []) as Promise<
    Printed[]
  >;

test("chủ quán bật tắt phiếu bếp, chọn cách in hóa đơn và in thử ngay ở trang máy in", async ({
  page,
}) => {
  await recordPrints(page);
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  await page.goto("/quan-ly/khu-che-bien");
  const kitchen = page.getByRole("switch", { name: "In phiếu bếp" });
  const viaPrinter = page.getByRole("button", { name: "Máy in của quán", exact: true });
  const viaBrowser = page.getByRole("button", { name: "Hộp thoại của trình duyệt" });
  const test = page.getByRole("button", { name: "In thử hóa đơn" });
  await expect(kitchen).toBeChecked();
  await expect(viaBrowser).toHaveAttribute("aria-pressed", "true");

  try {
    await kitchen.click();
    await expect(kitchen).not.toBeChecked();
    await expect(page.getByText("Đang tắt in phiếu bếp toàn quán.")).toBeVisible();
    await page.reload();
    await expect(kitchen).not.toBeChecked();

    await page.getByRole("button", { name: "Giấy 58mm" }).click();
    await expect(page.getByRole("button", { name: "Giấy 58mm" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(test).toBeEnabled();
    await test.click();
    await expect.poll(() => prints(page)).toHaveLength(1);
    expect((await prints(page))[0]).toEqual({
      title: "In thử",
      pages: 1,
      widthMm: 48,
      screenText: "",
    });

    await viaPrinter.click();
    await expect(viaPrinter).toHaveAttribute("aria-pressed", "true");
    await expect(test).toHaveCount(0);
  } finally {
    await call(page, "PUT", "/api/admin/settings", {
      "kitchen.printEnabled": true,
      "receipt.printVia": "browser",
      "receipt.browserPaper": 80,
    });
  }
});

test("thu ngân in tạm tính, hóa đơn và in lại bằng hộp thoại của trình duyệt", async ({ page }) => {
  await recordPrints(page);
  await openPos(page, SEED.cashier);
  await ensureShift(page);
  await page.reload();
  await expect(page.locator("[data-ready='1']")).toBeVisible();
  const table = "S6"; // bàn riêng, vì phiếu đã thu tiền còn nằm trên màn bếp
  await freeTable(page, table);
  await openTable(page, table);
  await addProduct(page, "DEMO-M01");

  const bill = page.getByTestId("nut-tam-tinh");
  await bill.click();
  await expect(bill).toHaveText("In tạm tính (1)");
  await expect.poll(() => prints(page)).toHaveLength(1);
  expect((await prints(page))[0]).toMatchObject({ pages: 1, widthMm: 72, screenText: "" });
  expect((await prints(page))[0].title).toMatch(/tạm tính/i);

  await page.getByTestId("nut-thanh-toan").click();
  await expect(page.getByLabel("In hóa đơn khi thu đủ")).toBeChecked();
  await expect(page.getByLabel("Mở két khi có tiền mặt")).toHaveCount(0);
  await expect(page.getByText("Hóa đơn in bằng hộp thoại của trình duyệt.")).toBeVisible();
  await page.getByTestId("nut-thu-tien").click();
  const done = page.getByTestId("da-thu-du");
  await expect(done).toBeVisible();
  await expect.poll(() => prints(page)).toHaveLength(2);
  expect((await prints(page))[1].title).toMatch(/hóa đơn/i);
  await expect(done).not.toContainText("Chưa in được");

  await done.getByRole("button", { name: "In lại hóa đơn" }).click();
  await expect.poll(() => prints(page)).toHaveLength(3);

  // Hộp thoại in đóng lại thì bàn phím vẫn ở màn thu ngân
  await done.getByRole("button", { name: /Xong · về sơ đồ bàn/ }).click();
  await expect(done).toHaveCount(0);

  // Trình duyệt không mở được két nên không bày nút không dùng được
  await page.getByTestId("ca-dang-mo").click();
  await expect(page.getByTestId("mo-ket-ca")).toBeVisible();
  await expect(page.getByTestId("menu-mo-ket")).toHaveCount(0);
});
