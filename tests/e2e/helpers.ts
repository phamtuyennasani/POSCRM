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
  owner: { name: "Minh", username: "minh", password: "chuquan123" },
  manager: { name: "Hòa", username: "hoa", pin: "2222" },
  cashier: { name: "Mai", username: "mai", pin: "1111" },
  waiter: { name: "Tuấn", username: "tuan", pin: "3333" },
  kitchen: { name: "Long", username: "long", pin: "4444" },
};

/** Dùng đúng biểu mẫu web, bàn phím số chỉ dành cho màn khóa. */
export async function loginWithPassword(page: Page, name: string, password: string) {
  const account = Object.values(SEED).find((u) => u.name === name);
  await page.goto("/dang-nhap");
  await page.getByLabel("Tên đăng nhập", { exact: true }).fill(account?.username ?? name);
  await page.getByLabel("Mật khẩu hoặc mã PIN", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.waitForURL((u) => u.pathname !== "/dang-nhap");
}
export const loginWithPin = loginWithPassword;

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
  // Máy chủ trả lời thì mới biết có cần PIN không; lần gọi đầu sau khi mở máy chủ có thể mất vài giây.
  const [answer] = await Promise.all([
    page.waitForResponse((r) => /\/api\/orders\/[^/]+\/cancel$/.test(r.url())),
    page.getByTestId("xac-nhan-huy-don").click(),
  ]);
  if (answer.status() === 403) {
    const pin = page.getByRole("dialog", { name: "Cần quản lý duyệt" });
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
