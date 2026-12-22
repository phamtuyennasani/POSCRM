import { test, expect } from "@playwright/test";
import {
  SEED,
  addProduct,
  call,
  cancelCurrentOrder,
  freeTable,
  openPos,
  openTable,
} from "./helpers";

// Luồng gọi món trên màn thu ngân (T1A.15, T1A.16). Dùng thực đơn và bàn mẫu
// (tsx prisma/seed.ts --demo). Mỗi bài tự hủy đơn của mình khi xong để bàn trở về trống.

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

test("mạng chậm, chạm bàn này rồi chạm ngay bàn khác: màn hình là bàn chạm sau cùng", async ({
  page,
}) => {
  const [first, second] = ["Bàn 9", "Bàn 10"];
  await openPos(page, SEED.cashier);
  await freeTable(page, first);
  await freeTable(page, second);
  type Floor = { tables: { id: string; name: string }[] };
  const { tables } = await call<Floor>(page, "GET", "/api/pos/floor");
  const ids: string[] = [];
  for (const name of [first, second]) {
    const { id } = await call<{ id: string }>(page, "POST", "/api/orders", {
      type: "DINE_IN",
      tableIds: [tables.find((t) => t.name === name)!.id],
      guestCount: 2,
    });
    ids.push(id);
  }
  const panel = page.getByTestId("vung-don");
  // Đơn chạm trước về sau khi đã chạm bàn thứ hai nhưng trước đơn thứ hai, rồi đảo lại
  for (const [slow, fast] of [
    [500, 900],
    [900, 300],
  ]) {
    await page.reload();
    await expect(page.locator("[data-ready='1']")).toBeVisible();
    for (const [i, ms] of [slow, fast].entries())
      await page.route(`**/api/orders/${ids[i]}`, async (route) => {
        await new Promise((r) => setTimeout(r, ms));
        await route.continue();
      });
    const replies = ids.map((id) => page.waitForResponse((r) => r.url().endsWith(id)));
    await page.getByTestId(`ban-${first}`).click();
    await page.getByTestId(`ban-${second}`).click();
    await Promise.all(replies);
    await expect(panel).toContainText(second);
    await page.waitForTimeout(300);
    await expect(panel).toContainText(second);
    await page.unrouteAll({ behavior: "wait" });
  }
  for (const id of ids)
    await call(page, "POST", `/api/orders/${id}/cancel`, { reason: "Mở nhầm bàn" });
});

test("món đã cân: sửa nhẹ hơn phải ghi lý do và có PIN quản lý", async ({ page }) => {
  const table = "Bàn 8";
  await openPos(page, SEED.cashier);
  await freeTable(page, table);
  await openTable(page, table);
  await addProduct(page, "DEMO-H01");
  await page.getByRole("button", { name: /^Gửi bếp/ }).click();
  await expect(page.getByTestId("dong-nhap")).toHaveCount(0);

  const line = page.getByTestId("vung-don");
  const dialog = page.getByRole("dialog", { name: /Nhập cân thực tế/ });
  const type = async (weight: string) => {
    await line
      .getByRole("button", { name: /Nhập cân/ })
      .first()
      .click();
    for (const k of weight) await dialog.getByRole("button", { name: k, exact: true }).click();
  };
  await type("1,5");
  await dialog.getByTestId("luu-so").click();
  await expect(dialog).toBeHidden();

  await type("1,2");
  await expect(dialog).toContainText("Đã cân");
  await expect(dialog.getByTestId("luu-so")).toBeDisabled();
  await dialog.getByLabel("Lý do cân lại nhẹ hơn").fill("Cân nhầm cả khay");
  await dialog.getByTestId("luu-so").click();
  const pin = page.getByRole("dialog", { name: "Cần quản lý duyệt" });
  await expect(pin).toContainText("cân lại nhẹ hơn");
  for (const d of SEED.manager.pin) await pin.getByRole("button", { name: d, exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(line).toContainText("1,2");
  await cancelCurrentOrder(page);
});
