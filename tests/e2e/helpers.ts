import { expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

/** Chuẩn bị dữ liệu thử bằng chính phiên của trang đã đăng nhập. */
export async function call<T>(page: Page, method: string, url: string, data?: unknown): Promise<T> {
  const r = await page.request.fetch(url, {
    method,
    data,
    headers: { origin: new URL(page.url()).origin, "idempotency-key": randomUUID() },
  });
  expect(r.ok(), `${method} ${url}: ${await r.text()}`).toBe(true);
  return (await r.json()) as T;
}

export async function ensureShift(page: Page) {
  const { shift } = await call<{ shift: unknown }>(page, "GET", "/api/shifts/current");
  if (!shift) await call(page, "POST", "/api/shifts", { openingCash: 1_000_000 });
}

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
  // Đủ 4 số thì tự đăng nhập, không cần bấm "Vào".
  for (const d of pin) await page.getByRole("button", { name: d, exact: true }).click();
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

// Màn thu ngân dùng chung cho các bài luồng (thực đơn và bàn mẫu: tsx prisma/seed.ts --demo)

export async function openPos(page: Page, who: { name: string; pin: string }) {
  await loginWithPin(page, who.name, who.pin);
  await page.goto("/thu-ngan");
  // Chờ trang chạy xong phía trình duyệt rồi mới bấm
  await expect(page.locator("[data-ready='1']")).toBeVisible();
}

/** Bàn đang có khách từ lần chạy trước: hủy đơn để bắt đầu sạch. */
export async function freeTable(page: Page, table: string) {
  await page.getByRole("tab", { name: "Phòng bàn" }).click();
  const tile = page.getByTestId(`ban-${table}`);
  if (!/Có khách|Đã in tạm tính/.test((await tile.textContent()) ?? "")) return;
  await tile.click();
  await cancelCurrentOrder(page);
  await page.getByRole("tab", { name: "Phòng bàn" }).click();
  await expect(tile).toContainText("Trống");
}

/** Hủy đơn đang mở; đơn đã gửi bếp thì quản lý nhập PIN duyệt. */
export async function cancelCurrentOrder(page: Page) {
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

export async function openTable(page: Page, table: string) {
  await page.getByTestId(`ban-${table}`).click();
  await page.getByTestId("mo-ban").click();
  // Mặc định mở bàn xong nhảy sang thực đơn
  await expect(page.getByTestId("tim-mon")).toBeVisible();
  await expect(page.getByTestId("vung-don")).toContainText(table);
}

export async function addProduct(page: Page, code: string) {
  const before = await page.getByTestId("dong-nhap").count();
  await page.getByTestId(`mon-${code}`).click();
  await expect(page.getByTestId("dong-nhap")).toHaveCount(before + 1);
}
