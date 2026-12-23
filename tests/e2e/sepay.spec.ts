import { createHmac } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import {
  SEED,
  addProduct,
  ensureShift,
  freeTable,
  loginWithPassword,
  openPos,
  openTable,
} from "./helpers";

// T5.24 trọn luồng SePay và hai cổng cùng bật (5.6.9, 5.6.10), bằng gói tin giả ký bằng khóa giả.
// Không gọi tới SePay hay Pay2S.

/** Khóa do nút "Tạo khóa" sinh ra ở bài đầu, các bài sau ký gói tin giả bằng đúng khóa đó. */
let KEY = "";
const TOKEN = `khoa-gia-e2e-${Date.now()}`;
const ACCOUNT = "0071000654321";
let seq = Date.now();

/** Gửi một gói theo bảng "Payload" của SePay, ký HMAC-SHA256, như thể SePay gửi tới. */
async function fromSepay(page: Page, content: string, transferAmount: number, key = KEY) {
  seq += 1;
  const data = JSON.stringify({
    id: seq,
    gateway: "VietinBank",
    transactionDate: "2026-12-23 10:00:00",
    accountNumber: ACCOUNT,
    subAccount: "",
    code: null,
    content,
    transferType: "in",
    description: content,
    transferAmount,
    accumulated: 0,
    referenceCode: `FT${seq}`,
  });
  const at = String(Math.floor(Date.now() / 1000));
  const r = await page.request.post("/api/sepay?cn=CN1", {
    headers: {
      "content-type": "application/json",
      "x-sepay-timestamp": at,
      "x-sepay-signature":
        "sha256=" + createHmac("sha256", key).update(`${at}.${data}`).digest("hex"),
    },
    data,
  });
  return r.status();
}
async function fromPay2s(page: Page, content: string, transferAmount: number) {
  seq += 1;
  const transaction = {
    id: seq,
    accountNumber: ACCOUNT,
    content,
    transferType: "IN",
    transferAmount,
  };
  const r = await page.request.post("/api/pay2s?cn=CN1", {
    headers: { authorization: `Bearer ${TOKEN}` },
    data: { transactions: [transaction] },
  });
  return r.status();
}

const settings = async (page: Page) => {
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  await page.goto("/quan-ly/cai-dat?tab=thanh-toan");
};
/** Điền hộp cài đặt của một cổng rồi lưu. */
async function fill(page: Page, name: "Pay2S" | "SePay", key?: string) {
  const dialog = page.getByRole("dialog", { name: `Kết nối ${name}` });
  await dialog.getByLabel(/^Ngân hàng/).selectOption("970415");
  await dialog.getByLabel(/^Số tài khoản/).fill(ACCOUNT);
  await dialog.getByLabel(/^Tên chủ tài khoản/).fill("Nhà hàng thử");
  const secret = dialog.getByTestId("khoa-cong");
  if (key) await secret.fill(key);
  else {
    await dialog.getByRole("button", { name: "Tạo khóa", exact: true }).click();
    await expect(secret).toHaveValue(/^[A-Za-z0-9]{40}$/);
    const first = await secret.inputValue();
    await dialog.getByRole("button", { name: "Tạo khóa khác" }).click();
    await expect(secret).not.toHaveValue(first);
    KEY = await secret.inputValue();
    await expect(dialog.getByRole("button", { name: "Chép", exact: true }).last()).toBeVisible();
  }
  if (name === "SePay") await expect(dialog).toContainText("SEVQR CN1DH000123");
  await dialog.getByTestId("luu-cong").click();
  // Lần đầu lưu là bật luôn; cài lại một cổng đang tắt thì vẫn tắt, gạt nút để bật
  const saved = await page.getByText(new RegExp(`Đã lưu, ${name} đang`)).textContent();
  const on = page.getByRole("switch", { name: `Bật ${name}` });
  if (saved?.includes("tắt")) await on.click();
  await expect(on).toBeChecked();
}
async function openTransfer(page: Page) {
  await freeTable(page, "S3");
  await openTable(page, "S3");
  await addProduct(page, "DEMO-M01");
  await page.getByRole("button", { name: /^Gửi bếp/ }).click();
  await expect(page.getByTestId("dong-nhap")).toHaveCount(0);
  await page.keyboard.press("F9");
  const pay = page.getByTestId("man-thanh-toan");
  await pay.getByRole("tab", { name: "Chuyển khoản" }).click();
  await expect(pay.getByTestId("cho-tien-ve")).toBeVisible();
  const memo = (await pay.getByTestId("noi-dung-ck").textContent())!.trim();
  const due = Number((await pay.getByTestId("con-phai-thu").textContent())!.replace(/\D/g, ""));
  return { pay, memo, due };
}

test.describe.configure({ mode: "serial" });

test("T5.24 chủ quán gạt nút bật SePay, bấm tạo khóa, cài xong là chạy, khóa không hiện lại", async ({
  page,
}) => {
  await settings(page);
  const on = page.getByRole("switch", { name: "Bật SePay" });
  if (await on.isChecked()) await on.click();
  const open = page.getByTestId("cai-SEPAY");
  if ((await open.textContent())?.includes("Sửa")) await open.click();
  else await on.click(); // chưa cài thì gạt nút là mở hộp cài đặt
  await fill(page, "SePay");
  await page.reload();
  await expect(on).toBeChecked();
  await expect(page.getByText(`VietinBank · ${ACCOUNT}`).first()).toBeVisible();
  expect(await page.content()).not.toContain(KEY);
});

test("T5.24 tiền về qua SePay thì màn thu ngân đang mở tự báo", async ({ page }) => {
  await openPos(page, SEED.cashier);
  await ensureShift(page);
  const { pay, memo, due } = await openTransfer(page);
  expect(memo).toMatch(/^SEVQR CN1DH\d{6}$/);
  expect(await fromSepay(page, `${memo}-CHUYEN TIEN`, due, "khoa-sai-0000")).toBe(401);
  await expect(pay.getByTestId("cho-tien-ve")).toBeVisible();
  expect(await fromSepay(page, `${memo}-CHUYEN TIEN`, due)).toBe(200);
  await expect(page.getByTestId("tu-ghi-thu")).toBeVisible({ timeout: 5_000 });
  await expect(page.getByTestId("da-thu-du")).toBeVisible();
});

test("T5.24 bật cả hai cổng: hai tin báo một lần chuyển chỉ hiện một khoản", async ({ page }) => {
  await settings(page);
  await page.getByTestId("cai-PAY2S").click();
  await fill(page, "Pay2S", TOKEN);
  await expect(page.getByRole("switch", { name: "Bật SePay" })).toBeChecked();
  await expect(page.getByText("Hai cổng cùng theo dõi một tài khoản")).toBeVisible();

  await page.context().clearCookies();
  await openPos(page, SEED.cashier);
  await ensureShift(page);
  const { pay, memo, due } = await openTransfer(page);
  const part = due - 10_000;
  expect(await fromSepay(page, memo, part)).toBe(200);
  const banner = pay.getByTestId("tien-da-ve");
  await banner.getByTestId("ghi-thu-tien-ve").click();
  await expect(pay.getByTestId("con-phai-thu")).toContainText("10.000");
  expect(await fromPay2s(page, `CT ${memo}`, part)).toBe(200);
  await expect(banner).toHaveCount(0);
  await expect(pay.getByTestId("con-phai-thu")).toContainText("10.000");
  expect(await fromPay2s(page, memo, 10_000)).toBe(200);
  await expect(page.getByTestId("tu-ghi-thu")).toBeVisible({ timeout: 5_000 });
});

test("T5.24 tắt cả hai cổng thì webhook bị từ chối và mã QR về như cũ", async ({ page }) => {
  await settings(page);
  for (const name of ["Bật Pay2S", "Bật SePay"]) {
    const on = page.getByRole("switch", { name });
    await on.click();
    await expect(on).not.toBeChecked();
  }
  await expect(page.getByText("Đang tắt cả hai")).toBeVisible();
  expect(await fromSepay(page, "CN1DH000001", 10_000)).toBe(401);
  expect(await fromPay2s(page, "CN1DH000001", 10_000)).toBe(401);
});
