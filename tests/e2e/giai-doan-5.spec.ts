import { test, expect } from "@playwright/test";
import { SEED, loginWithPassword, openPos, call, freeTable, cancelCurrentOrder } from "./helpers";
import { businessDay } from "../../src/lib/business-day";
test("GĐ5 · xếp lịch, chấm công, thiết lập lương và giới hạn quyền", async ({ page, browser }) => {
  test.setTimeout(100000);
  const tag = String(Date.now()).slice(-8),
    name = "An " + tag,
    shift = "Sáng " + tag,
    today = businessDay(new Date(), "00:00");
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog");
  const save = async () => {
    await dialog.getByRole("button", { name: "Lưu", exact: true }).click();
    await expect(dialog).toHaveCount(0);
  };
  await page.goto("/quan-ly/lich-lam-viec");
  await button("+ Nhân viên").click();
  await dialog.getByLabel("Họ tên").fill(name);
  await dialog.getByLabel("Chức danh").fill("Bếp");
  await save();
  await expect(button(name)).toBeVisible();
  await button("+ Ca làm việc").click();
  await dialog.getByLabel("Tên ca").fill(shift);
  await save();
  await expect(page.getByText(shift, { exact: true }).first()).toBeVisible();
  await button("Xếp ca " + name + " " + today).click();
  await dialog.getByRole("combobox").selectOption({ label: shift });
  await save();
  await expect(button(shift)).toBeVisible();
  await page.goto("/quan-ly/cham-cong");
  const row = page.getByRole("row").filter({ hasText: name });
  await row.getByRole("button", { name: "Chấm công" }).click();
  await dialog.getByLabel("Giờ vào").fill("08:12");
  await save();
  await expect(row).toContainText("12′");
  await page.goto("/quan-ly/bang-luong");
  await page.getByLabel("Chọn nhân viên").selectOption({ label: name + " · Bếp" });
  await page.getByLabel("Mức lương (đ)").fill("260000");
  await button("Lưu thiết lập").click();
  await expect(page.getByText("Đã lưu", { exact: true }).first()).toBeVisible();
  await page.reload();
  await page.getByLabel("Chọn nhân viên").selectOption({ label: name + " · Bếp" });
  await expect(page.getByLabel("Mức lương (đ)")).toHaveValue("260000");
  await page.goto("/quan-ly/tin-nhan");
  await button("Cảnh báo cho chủ quán").click();
  await expect(page.getByText("Báo cáo cuối ngày", { exact: true })).toBeVisible();
  const cashier = await browser.newPage();
  try {
    await openPos(cashier, SEED.cashier);
    expect((await cashier.request.get("/api/admin/staff")).status()).toBe(403);
  } finally {
    await cashier.close();
  }
});
test("GĐ5 · khách gọi trên màn 390px, thu ngân xác nhận, bếp nhận và khách theo dõi", async ({
  page,
  browser,
}) => {
  test.setTimeout(110000);
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  const guest = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const pos = await browser.newPage();
  const table = "Bàn 11";
  const configure = (enabled: boolean) =>
    call(page, "POST", "/api/guest-desk", {
      op: "settings",
      d: {
        enabled,
        autoSend: false,
        invoice: false,
        booking: false,
        autoPay: false,
        voice: false,
        hidden: [],
        radius: 0,
        lat: null,
        lng: null,
      },
    });
  await configure(true);
  try {
    await openPos(pos, SEED.cashier);
    await freeTable(pos, table);
    await page.goto("/quan-ly/goi-mon-qr");
    const tile = page
      .locator("div.break-inside-avoid")
      .filter({ has: page.getByText(table, { exact: true }) });
    const link = await tile.getByRole("link", { name: "Mở trang" }).getAttribute("href");
    const local = new URL(link!, page.url());
    await guest.goto(local.pathname + local.hash);
    await expect(guest.getByPlaceholder(/Tìm món/)).toBeVisible();
    await guest.getByPlaceholder(/Tìm món/).fill("com chien");
    await guest
      .getByRole("button", { name: /Cơm chiên hải sản/ })
      .first()
      .click();
    await guest.getByRole("button", { name: /Thêm vào giỏ/ }).click();
    await guest.getByRole("button", { name: /Giỏ món/ }).click();
    await guest.getByRole("button", { name: /Gửi yêu cầu/ }).click();
    await expect(guest.getByText("Đã gửi tới quán")).toBeVisible();
    await expect(pos.getByTestId("ban-" + table)).toContainText("QR 1", { timeout: 10000 });
    await pos.getByRole("button", { name: /Yêu cầu QR và tiền về/ }).click();
    await pos.getByRole("button", { name: "Xác nhận và gửi bếp" }).first().click();
    await expect(guest.getByText("Quán đã nhận món")).toBeVisible({ timeout: 15000 });
    await expect(guest.getByText(/Đã gửi bếp/)).toBeVisible();
    await pos.keyboard.press("Escape");
    await expect(pos.getByTestId("ban-" + table)).toContainText("Có khách");
    await pos.getByTestId("ban-" + table).click();
    await cancelCurrentOrder(pos);
  } finally {
    await configure(false);
    await pos.close();
    await guest.close();
  }
});
