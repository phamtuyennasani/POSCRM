import { test, expect, type Page } from "@playwright/test";
import { SEED, openPos } from "./helpers";

const btn = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const bar = (page: Page) => page.locator(".pos-bar");
const duty = (page: Page) => btn(page, "Thu ngân trực ca");
const panel = (page: Page) => page.getByRole("dialog", { name: "Thu ngân trực ca", exact: true });

async function handOver(page: Page) {
  await duty(page).click();
  const desk = panel(page);
  const mai = desk.getByRole("button", { name: /Mai.*@mai/ });
  const search = desk.getByLabel("Tìm thu ngân");
  await expect(desk.getByText("Chọn người đứng quầy")).toBeVisible();
  if (await search.isVisible()) await search.fill("mai");
  await mai.click();
  await btn(page, "Giao quầy").click();
  await expect(bar(page)).toContainText("Đang trực quầy");
  await expect(bar(page)).toContainText("Mai");
  await expect(btn(page, "Điều hành ca")).toHaveCount(0);
  await page.locator("[data-ready='1']").waitFor();
}
async function confirm(page: Page, pin: string) {
  const box = page.getByRole("dialog");
  await expect(box.getByText(/PIN Quản lý/)).toContainText("Hòa");
  for (const digit of pin) await box.getByRole("button", { name: digit, exact: true }).click();
  await btn(page, "Xác nhận").click();
}

test("Giao quầy trên hai tab, khóa, mở và trở lại điều hành bằng PIN Quản lý", async ({
  page,
  context,
}) => {
  await openPos(page, SEED.manager);
  for (const width of [768, 1024, 1280, 1366, 1536]) {
    await page.setViewportSize({ width, height: 768 });
    const plus = btn(page, "Về phòng bàn để mở đơn mới");
    await plus.click();
    await expect(page.getByRole("tab", { name: "Phòng bàn" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await duty(page).click({ trial: true });
    await expect(page.getByTestId("ten-chi-nhanh")).toBeVisible();
    expect(
      await bar(page).evaluate((el) => el.scrollWidth <= el.clientWidth && el.clientHeight < 90),
    ).toBe(true);
  }
  const second = await context.newPage();
  await second.goto("/thu-ngan");
  await second.locator("[data-ready='1']").waitFor();
  await expect(btn(second, "Điều hành ca")).toBeVisible();
  await handOver(page);
  await expect(bar(second)).toContainText("Đang trực quầy");
  await expect(btn(second, "Điều hành ca")).toHaveCount(0);
  await page.reload();
  await page.locator("[data-ready='1']").waitFor();
  await expect(bar(page)).toContainText("Mai");
  await expect(btn(page, "Lịch hẹn")).toBeVisible();
  for (const path of ["/api/pos/shift-report", "/api/pos/roster", "/api/admin/users"])
    expect((await page.request.get(path)).status()).toBe(403);
  // Người mở ca cũng có thể là Mai, nên chọn đúng tài khoản được giao quầy.
  await bar(page)
    .getByRole("button", { name: /Mai.*Đang trực quầy/ })
    .click();
  await page.getByRole("button", { name: /Khóa màn hình/ }).click();
  await expect(page).toHaveURL(/\/khoa-man-hinh$/);
  await expect(page.getByRole("button", { name: /Mai/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /Minh/ })).toHaveCount(0);
  for (const d of SEED.cashier.pin) await btn(page, d).click();
  await expect(bar(page)).toContainText("Đang trực quầy");
  // Chữ trên thanh có sẵn từ máy chủ; chờ trang chạy xong phía trình duyệt rồi mới bấm
  await page.locator("[data-ready='1']").waitFor();
  await duty(page).click();
  await btn(page, "Trở lại điều hành").click();
  await confirm(page, SEED.cashier.pin);
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("PIN không đúng");
  await expect(bar(page)).toContainText("Mai");
  await confirm(page, SEED.manager.pin);
  await expect(btn(page, "Điều hành ca")).toBeVisible();
  await expect(btn(second, "Điều hành ca")).toBeVisible();
  await expect(bar(page)).toContainText("Hòa");
});

test("Đổi từ Mai sang thu ngân khác tại POS phải xác nhận lại PIN", async ({
  page,
  request,
  baseURL,
}) => {
  const headers = { origin: new URL(baseURL!).origin };
  const owner = await request.post("/api/auth/login", {
    headers,
    data: { username: SEED.owner.username, secret: SEED.owner.password },
  });
  expect(owner.ok()).toBeTruthy();
  const { users } = await (await request.get("/api/admin/users")).json();
  const roleId = users.find(
    (u: { username: string }) => u.username === SEED.cashier.username,
  ).roleId;
  const username = "cathu" + Date.now();
  const result = await request.post("/api/admin/users", {
    headers,
    data: { roleId, username, displayName: "Lan trực ca", loginMethod: "PIN", secret: "4921" },
  });
  expect(result.ok()).toBeTruthy();
  const { id } = await result.json();
  try {
    await openPos(page, SEED.manager);
    await handOver(page);
    await duty(page).click();
    await expect(panel(page).getByText("Đang trực quầy")).toBeVisible();
    const search = panel(page).getByLabel("Tìm thu ngân");
    await expect(panel(page).getByText("Bàn giao cho")).toBeVisible();
    if (await search.isVisible()) await search.fill(username);
    await panel(page)
      .getByRole("button", { name: new RegExp(username) })
      .click();
    await btn(page, "Đổi người trực").click();
    await expect(btn(page, "Xác nhận")).toBeDisabled();
    await confirm(page, SEED.manager.pin);
    await expect(bar(page)).toContainText("Lan trực ca");
    await expect(btn(page, "Điều hành ca")).toHaveCount(0);
    const { user } = await (await page.request.get("/api/auth/me")).json();
    expect(user).toMatchObject({
      id,
      roleCode: "CASHIER",
      dutyManager: { name: SEED.manager.name },
    });
  } finally {
    const stop = await request.post("/api/admin/users/" + id + "/active", {
      headers,
      data: { active: false },
    });
    expect(stop.ok()).toBeTruthy();
  }
});
