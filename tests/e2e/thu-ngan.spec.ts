import { test, expect, type Page } from "@playwright/test";
import { SEED, loginWithPin } from "./helpers";

// Luồng gọi món trên màn thu ngân (T1A.15, T1A.16). Dùng thực đơn và bàn mẫu
// (tsx prisma/seed.ts --demo). Mỗi bài tự hủy đơn của mình khi xong để bàn trở về trống.

async function openPos(page: Page, who: { name: string; pin: string }) {
  await loginWithPin(page, who.name, who.pin);
  await page.goto("/thu-ngan");
  // Chờ trang chạy xong phía trình duyệt rồi mới bấm
  await expect(page.locator("[data-ready='1']")).toBeVisible();
}

/** Bàn đang có khách từ lần chạy trước: hủy đơn để bắt đầu sạch. */
async function freeTable(page: Page, table: string) {
  await page.getByRole("tab", { name: "Phòng bàn" }).click();
  const tile = page.getByTestId(`ban-${table}`);
  if (!(await tile.textContent())?.includes("Có khách")) return;
  await tile.click();
  await cancelCurrentOrder(page);
  await page.getByRole("tab", { name: "Phòng bàn" }).click();
}

/** Hủy đơn đang mở; đơn đã gửi bếp thì quản lý nhập PIN duyệt. */
async function cancelCurrentOrder(page: Page) {
  await page.getByRole("button", { name: "Hủy đơn", exact: true }).click();
  await page.getByRole("button", { name: "Mở nhầm bàn" }).click();
  await page.getByTestId("xac-nhan-huy-don").click();
  const pin = page.getByRole("dialog", { name: "Cần quản lý duyệt" });
  const needPin = await pin
    .waitFor({ state: "visible", timeout: 2_000 })
    .then(() => true)
    .catch(() => false);
  if (needPin) {
    for (const d of SEED.manager.pin)
      await pin.getByRole("button", { name: d, exact: true }).click();
  }
  await expect(page.getByText("Đã hủy đơn").first()).toBeVisible();
}

async function openTable(page: Page, table: string) {
  await page.getByTestId(`ban-${table}`).click();
  await page.getByTestId("mo-ban").click();
  // Mặc định mở bàn xong nhảy sang thực đơn
  await expect(page.getByTestId("tim-mon")).toBeVisible();
  await expect(page.getByTestId("vung-don")).toContainText(table);
}

async function addProduct(page: Page, code: string) {
  const before = await page.getByTestId("dong-nhap").count();
  await page.getByTestId(`mon-${code}`).click();
  await expect(page.getByTestId("dong-nhap")).toHaveCount(before + 1);
}

test("T1A.15 mở bàn, gọi 3 món, gửi bếp, gọi thêm 2 món, gửi bếp lần hai", async ({ page }) => {
  const table = "Bàn 12";
  await openPos(page, SEED.cashier);
  await freeTable(page, table);
  await openTable(page, table);

  // Đợt 1: 3 món, trong đó một món tìm theo tên gõ không dấu
  await addProduct(page, "DEMO-M01");
  await addProduct(page, "DEMO-K01");
  await page.getByTestId("tim-mon").fill("bia tiger");
  await page.getByTestId("tim-mon").press("Enter");
  await expect(page.getByTestId("dong-nhap")).toHaveCount(3);
  await page.getByRole("button", { name: /^Gửi bếp/ }).click();
  await expect(page.getByText("Đã gửi bếp 3 món")).toBeVisible();
  await expect(page.getByTestId("dong-nhap")).toHaveCount(0);

  // Đợt 2: 2 món, gửi bằng phím F10
  await page.getByTestId("tim-mon").fill("");
  await addProduct(page, "DEMO-M04");
  await addProduct(page, "DEMO-B04");
  await page.keyboard.press("F10");
  await expect(page.getByText("Đã gửi bếp 2 món")).toBeVisible();
  await expect(page.getByTestId("dong-nhap")).toHaveCount(0);
  await expect(page.getByTestId("tong-tien")).toContainText("325.000"); // 165 + 65 + 25 + 55 + 15 nghìn

  // Lịch sử gửi bếp có đúng hai lần gửi, món đợt nào nằm đợt đó
  await page.getByRole("button", { name: "Lịch sử gửi bếp" }).click();
  const history = page.getByRole("dialog", { name: "Lịch sử gửi bếp" });
  await expect(history.getByText("Gửi bếp lần 1")).toBeVisible();
  await expect(history.getByText("Gửi bếp lần 2")).toBeVisible();
  await expect(history.getByText("Gửi bếp lần 3")).toHaveCount(0);
  await expect(history).toContainText("Rau muống xào tỏi");
  await page.keyboard.press("Escape");

  await cancelCurrentOrder(page);
  await page.getByRole("tab", { name: "Phòng bàn" }).click();
  await expect(page.getByTestId(`ban-${table}`)).toContainText("Trống");
});

test("T1A.16 hai máy cùng mở một bàn: thêm món ở máy này, máy kia thấy ngay", async ({
  browser,
}) => {
  const table = "Bàn 11";
  const a = await browser.newContext();
  const b = await browser.newContext();
  const pa = await a.newPage();
  const pb = await b.newPage();
  await openPos(pa, SEED.cashier);
  await openPos(pb, SEED.manager);
  await freeTable(pa, table);

  // Máy A mở bàn: máy B thấy bàn chuyển sang có khách mà không cần tải lại trang
  await openTable(pa, table);
  await expect(pb.getByTestId(`ban-${table}`)).toContainText("Có khách", { timeout: 5_000 });
  await addProduct(pa, "DEMO-M01");

  // Máy B chọn bàn đó, thấy món máy A vừa gọi
  await pb.getByTestId(`ban-${table}`).click();
  await expect(pb.getByTestId("vung-don")).toContainText("Bò lúc lắc");

  // Máy A gọi thêm: máy B tự cập nhật
  await addProduct(pa, "DEMO-K01");
  await expect(pb.getByTestId("vung-don")).toContainText("Gỏi cuốn tôm thịt", { timeout: 5_000 });

  // Máy B gửi bếp: máy A thấy món đã gửi
  await pb.getByRole("button", { name: /^Gửi bếp/ }).click();
  await expect(pb.getByText("Đã gửi bếp 2 món")).toBeVisible();
  await expect(pa.getByTestId("dong-nhap")).toHaveCount(0, { timeout: 5_000 });
  await expect(pa.getByTestId("vung-don")).toContainText("Đã gửi bếp");

  await cancelCurrentOrder(pa);
  await expect(pb.getByTestId(`ban-${table}`)).toContainText("Trống", { timeout: 5_000 });
  await a.close();
  await b.close();
});
