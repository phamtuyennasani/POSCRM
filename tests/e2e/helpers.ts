import { expect, type Page } from "@playwright/test";

// Tài khoản mẫu lấy từ prisma/seed.ts (chỉ dùng trên máy lập trình).
export const SEED = {
  owner: { name: "Minh", password: "chuquan123" },
  manager: { name: "Hòa", pin: "2222" },
  cashier: { name: "Mai", pin: "1111" },
  waiter: { name: "Tuấn", pin: "3333" },
  kitchen: { name: "Long", pin: "4444" },
};

/** Chọn người trên màn đăng nhập rồi bấm mã PIN trên bàn phím số. */
export async function loginWithPin(page: Page, name: string, pin: string) {
  await page.goto("/dang-nhap");
  await page
    .getByRole("button", { name: new RegExp(`^${initialsOf(name)}?\\s*${name}`) })
    .first()
    .click();
  for (const d of pin) await page.getByRole("button", { name: d, exact: true }).click();
  await page.getByRole("button", { name: "Vào", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/dang-nhap"));
}

export async function loginWithPassword(page: Page, name: string, password: string) {
  await page.goto("/dang-nhap");
  await page
    .getByRole("button", { name: new RegExp(name) })
    .first()
    .click();
  await page.locator('input[type="password"]').fill(password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/dang-nhap"));
}

function initialsOf(name: string) {
  return name.slice(0, 1);
}

export async function expectNoAccess(page: Page) {
  await expect(
    page.getByRole("heading", { name: "Bạn chưa có quyền vào trang này" }),
  ).toBeVisible();
}
