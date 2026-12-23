import { expect, test, type Page } from "@playwright/test";
import {
  SEED,
  addProduct,
  call,
  ensureShift,
  freeTable,
  loginWithPassword,
  openPos,
  openTable,
} from "./helpers";

// T5.20 trọn luồng Pay2S (5.6.6 đến 5.6.8) bằng gói webhook giả, mã bí mật giả. Không gọi tới Pay2S.

const TOKEN = `khoa-gia-e2e-${Date.now()}`;
const ACCOUNT = "0071000123456";
let seq = Date.now();

/** Gửi một gói theo mẫu trong tài liệu kỹ thuật webhook của Pay2S, như thể Pay2S gửi tới. */
async function bankIn(page: Page, content: string, transferAmount: number, token = TOKEN) {
  seq += 1;
  const r = await page.request.post("/api/pay2s?cn=CN1", {
    headers: { authorization: `Bearer ${token}` },
    data: {
      transactions: [
        {
          id: seq,
          gateway: "VCB",
          transactionDate: "2026-12-23 09:00:00",
          transactionNumber: `FT${seq}`,
          accountNumber: ACCOUNT,
          content,
          transferType: "IN",
          transferAmount,
          checksum: `thu-${seq}`,
        },
      ],
    },
  });
  return r.status();
}

// Bàn riêng cho bài này, vì phiếu đã thu tiền còn nằm trên màn bếp và làm lệch các bài của màn bếp
async function openTransfer(page: Page, table: string) {
  await freeTable(page, table);
  await openTable(page, table);
  await addProduct(page, "DEMO-M01");
  await page.getByRole("button", { name: /^Gửi bếp/ }).click();
  await expect(page.getByTestId("dong-nhap")).toHaveCount(0);
  await page.keyboard.press("F9");
  const pay = page.getByTestId("man-thanh-toan");
  await pay.getByRole("tab", { name: "Chuyển khoản" }).click();
  await expect(pay.getByTestId("ma-vietqr")).toBeVisible();
  await expect(pay.getByTestId("cho-tien-ve")).toBeVisible();
  const memo = (await pay.getByTestId("noi-dung-ck").textContent())!.trim();
  const due = Number((await pay.getByTestId("con-phai-thu").textContent())!.replace(/\D/g, ""));
  expect(memo).toMatch(/^CN1DH\d{6}$/);
  expect(due).toBeGreaterThan(0);
  return { pay, memo, due };
}

test.describe.configure({ mode: "serial" });

test("T5.20 chủ quán bật Pay2S, mã bí mật không hiện lại", async ({ page }) => {
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  await page.goto("/quan-ly/cai-dat?tab=thanh-toan");
  await page.getByTestId("cai-PAY2S").click();
  const dialog = page.getByRole("dialog", { name: "Kết nối Pay2S" });
  await dialog.getByLabel(/^Ngân hàng/).selectOption("970436");
  await dialog.getByLabel(/^Số tài khoản/).fill(ACCOUNT);
  await dialog.getByLabel(/^Tên chủ tài khoản/).fill("Nhà hàng thử");
  await dialog.getByTestId("khoa-cong").fill(TOKEN);
  await dialog.getByTestId("luu-cong").click();
  // Lần đầu lưu là bật luôn; cài lại một cổng đang tắt thì vẫn tắt, gạt nút để bật
  const saved = await page.getByText(/Đã lưu, Pay2S đang/).textContent();
  const on = page.getByRole("switch", { name: "Bật Pay2S" });
  if (saved?.includes("tắt")) await on.click();
  await expect(on).toBeChecked();
  const auto = page.getByRole("switch", { name: /Tự ghi thu/ });
  if (!(await auto.isChecked())) await auto.click();
  await expect(auto).toBeChecked();

  await page.reload();
  await page.getByTestId("cai-PAY2S").click();
  await expect(dialog.getByTestId("khoa-cong")).toHaveValue("");
  await expect(dialog).toContainText("Phần mềm không hiện lại khóa này");
  expect(await page.content()).not.toContain(TOKEN);
});

test("T5.20 tiền về đủ thì màn thu ngân đang mở tự báo, không tải lại trang", async ({ page }) => {
  await openPos(page, SEED.cashier);
  await ensureShift(page);
  const { pay, memo, due } = await openTransfer(page, "S4");
  await page.evaluate(() => ((window as unknown as { still?: boolean }).still = true));
  expect(await bankIn(page, `MBVCB.1.${memo}.CT tu 01`, due, "ma-sai-0000")).toBe(401);
  await expect(pay.getByTestId("cho-tien-ve")).toBeVisible();
  expect(await bankIn(page, `MBVCB.1.${memo}.CT tu 01`, due)).toBe(200);
  await expect(page.getByTestId("tu-ghi-thu")).toBeVisible({ timeout: 5_000 });
  await expect(page.getByTestId("da-thu-du")).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { still?: boolean }).still)).toBe(true);
});

test("T5.20 chuyển thiếu rồi chuyển nốt; khoản sai nội dung nằm ở danh sách chờ", async ({
  page,
}) => {
  await openPos(page, SEED.cashier);
  await ensureShift(page);
  const { pay, memo, due } = await openTransfer(page, "S5");
  expect(await bankIn(page, memo, due - 20_000)).toBe(200);
  const banner = pay.getByTestId("tien-da-ve");
  await expect(banner).toContainText("Khách chuyển thiếu");
  await expect(banner).toContainText("20.000");
  await expect(page.getByTestId("da-thu-du")).toHaveCount(0);
  await banner.getByTestId("ghi-thu-tien-ve").click();
  await expect(pay.getByTestId("con-phai-thu")).toContainText("20.000");
  await expect(banner).toHaveCount(0);
  expect(await bankIn(page, memo, 20_000)).toBe(200);
  await expect(page.getByTestId("tu-ghi-thu")).toBeVisible({ timeout: 5_000 });
  await page.keyboard.press("Enter");

  const note = `chuyen tien an ${seq}`;
  expect(await bankIn(page, note, 35_000)).toBe(200);
  await page.getByRole("button", { name: /^Yêu cầu QR và tiền về/ }).click();
  const row = page.getByTestId("khoan-tien-ve").filter({ hasText: note.toUpperCase() });
  await expect(row).toContainText("Nội dung không có mã đơn");
  await row.getByRole("button", { name: "Không thuộc đơn nào" }).click();
  await row.getByLabel("Lý do đóng khoản này").fill("Đã trả lại tiền cho khách");
  await row.getByRole("button", { name: "Đóng khoản này" }).click();
  await expect(row).toContainText("Đã đóng");
});

test("T5.20 tắt Pay2S thì mã QR trở lại như cũ", async ({ page }) => {
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  await page.goto("/quan-ly/cai-dat?tab=thanh-toan");
  const on = page.getByRole("switch", { name: "Bật Pay2S" });
  await on.click();
  await expect(on).not.toBeChecked();
  await expect(page.getByText("Đang tắt cả hai")).toBeVisible();
  expect(await bankIn(page, "CN1DH000001", 10_000)).toBe(401);
  const { target } = await call<{ target: { prefix: string; watched: boolean } | null }>(
    page,
    "GET",
    "/api/orders/01AAAAAAAAAAAAAAAAAAAAAAAA/transfer",
  );
  expect(target?.watched ?? false).toBe(false);
});
