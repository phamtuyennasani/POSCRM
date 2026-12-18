import { test, expect, type Page } from "@playwright/test";
import { SEED, addProduct, loginWithPassword, openPos } from "./helpers";

// Đơn từ app giao đồ ăn (2.7, T2.10, T2.21): thu ngân nhập đơn, thu bằng "app đối soát", chủ quán
// thấy số phải nhận sau chiết khấu, đánh dấu đã nhận rồi hủy. Mỗi lần chạy để lại một đơn đã thu;
// app thử chuyển sang ngừng dùng ở cuối bài, lần sau bật lại.

const APP = "App thử luồng";

/** Gọi API bằng phiên của trang (chuẩn bị dữ liệu, không phải bước đang kiểm). */
async function call<T>(page: Page, method: string, url: string, data?: unknown): Promise<T> {
  const r = await page.request.fetch(url, {
    method,
    data,
    headers: { origin: new URL(page.url()).origin, "idempotency-key": `e2e-${Date.now()}-${url}` },
  });
  expect(r.ok(), `${method} ${url}: ${await r.text()}`).toBe(true);
  return (await r.json()) as T;
}

interface Channel {
  id: string;
  name: string;
}

/** Đơn của app thử còn lại từ lần chạy hỏng trước: ghi đã nhận để bài sau chỉ thấy đơn của mình. */
async function settleLeftovers(page: Page, channelId: string) {
  const period = await call<{ from: string; to: string; today: string }>(
    page,
    "GET",
    "/api/app-orders",
  );
  const { lines } = await call<{ lines: { id: string; net: number; receipt: unknown }[] }>(
    page,
    "GET",
    `/api/app-orders/lines?channelId=${channelId}&from=${period.from}&to=${period.to}`,
  );
  const open = lines.filter((l) => !l.receipt);
  if (!open.length) return;
  const expected = open.reduce((s, l) => s + l.net, 0);
  await call(page, "POST", "/api/app-orders/receipts", {
    channelId,
    lineIds: open.map((l) => l.id),
    expected,
    received: expected,
    receivedDay: period.today,
  });
}

test("T2.10, T2.21 nhập đơn app, thu bằng app đối soát, đánh dấu đã nhận rồi hủy", async ({
  browser,
}) => {
  const a = await browser.newContext();
  const b = await browser.newContext();
  const admin = await a.newPage();
  const pos = await b.newPage();
  await loginWithPassword(admin, SEED.owner.name, SEED.owner.password);

  const { channels } = await call<{ channels: Channel[] }>(admin, "GET", "/api/admin/channels");
  const terms = { name: APP, commissionBp: 2000, feePerOrder: 1000 };
  const old = channels.find((c) => c.name === APP);
  const app = old ?? (await call<Channel>(admin, "POST", "/api/admin/channels", terms));
  const setActive = (active: boolean) =>
    call(admin, "PUT", `/api/admin/channels/${app.id}`, { ...terms, active });
  await setActive(true);
  await settleLeftovers(admin, app.id);
  const { shift } = await call<{ shift: unknown }>(admin, "GET", "/api/shifts/current");
  if (!shift) await call(admin, "POST", "/api/shifts", { openingCash: 1_000_000 });

  // Thu ngân nhập đơn: gõ mã kiểu nào cũng ra một mã
  const code = `LT-${Date.now().toString(36).toUpperCase()}`;
  await openPos(pos, SEED.cashier);
  await pos.getByTestId("nut-don-app").click();
  const entry = pos.getByRole("dialog", { name: "Đơn từ app giao đồ ăn" });
  await entry.getByRole("radio", { name: APP }).click();
  await entry.getByTestId("ma-don-app").fill(`#${code.toLowerCase()}`);
  await entry.getByTestId("mo-don-app").click();
  await expect(entry).toHaveCount(0);
  const order = pos.getByTestId("vung-don");
  await expect(order).toContainText(`${APP} · ${code}`);
  await addProduct(pos, "DEMO-M01");
  await expect(order.getByRole("button", { name: /^Tách/ })).toHaveCount(0);
  await pos.getByRole("button", { name: /^Gửi bếp/ }).click();
  await expect(pos.getByText("Đã gửi bếp 1 món")).toBeVisible();
  const total = Number(
    (await pos.getByTestId("tong-tien").innerText()).match(/[\d.]+/)![0].replaceAll(".", ""),
  );

  // Nhập lại đúng mã đó: báo trùng, mở được ngay đơn đã nhập
  await pos.keyboard.press("F8");
  await entry.getByRole("radio", { name: APP }).click();
  await entry.getByTestId("ma-don-app").fill(code);
  await entry.getByTestId("mo-don-app").click();
  await expect(entry).toContainText(`Mã ${code} của ${APP} đã nhập hôm nay`);
  await entry.getByRole("button", { name: "Mở đơn đó" }).click();
  await expect(entry).toHaveCount(0);
  await expect(order).toContainText("Bò lúc lắc");

  // "App đối soát" chọn sẵn, thu đủ một lần bấm
  await pos.keyboard.press("F9");
  await expect(pos.getByRole("tab", { name: "App đối soát" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await pos.getByTestId("nut-thu-tien").click();
  await expect(pos.getByText(/^Đã thu đủ/)).toBeVisible();
  await pos.getByRole("button", { name: /^Xong/ }).click();

  // Chủ quán: phải nhận = tiền món trừ 20% chiết khấu, trừ 1.000 phí
  const net = total - Math.round(total * 0.2) - 1000;
  const money = (n: number) => n.toLocaleString("vi-VN");
  await admin.goto("/quan-ly/doi-soat-app");
  const row = admin.getByTestId(`app-${APP}`);
  await row.getByRole("button", { name: APP }).click();
  const line = admin.getByRole("row").filter({ hasText: code });
  await expect(line).toContainText(money(net));
  await expect(line).toContainText("Chưa nhận");

  // Đánh dấu đã nhận riêng đơn này, app chuyển thiếu thì phải có lý do
  await row.getByRole("button", { name: "Đánh dấu đã nhận" }).click();
  const receive = admin.getByRole("dialog", { name: `Nhận tiền từ ${APP}` });
  const submit = receive.getByRole("button", { name: "Đánh dấu đã nhận" });
  await expect(receive.getByTestId("phai-nhan-chon")).toContainText(money(net));
  await receive.getByTestId("app-chuyen").fill(String(net - 5000));
  await expect(receive).toContainText("App chuyển thiếu 5.000đ");
  await expect(submit).toBeDisabled();
  await receive.getByRole("button", { name: "App trừ quảng cáo" }).click();
  await submit.click();
  await expect(receive).toHaveCount(0);
  await expect(line).toContainText("Đã nhận");
  await expect(row).toContainText("Đã nhận đủ");

  // Hủy lần nhận: đơn trở về chưa nhận
  const receipt = admin.getByRole("row").filter({ hasText: "App trừ quảng cáo" }).first();
  await receipt.getByRole("button", { name: "Hủy" }).click();
  const undo = admin.getByRole("dialog");
  await undo.getByPlaceholder("Ví dụ: chọn nhầm kỳ").fill("Bài thử");
  await undo.getByRole("button", { name: "Hủy lần nhận" }).click();
  await expect(undo).toHaveCount(0);
  await expect(line).toContainText("Chưa nhận");

  // Dọn: nhận đủ rồi ngừng dùng app thử
  await row.getByRole("button", { name: "Đánh dấu đã nhận" }).click();
  await submit.click();
  await expect(receive).toHaveCount(0);
  await expect(row).toContainText("Đã nhận đủ");
  await setActive(false);
  await a.close();
  await b.close();
});
