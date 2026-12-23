import "dotenv/config";
import { test, expect } from "@playwright/test";
import { SEED, call, ensureShift, loginWithPassword, openPos } from "./helpers";

test("CRM · tạo khách và mã, nhận bàn đặt trước, tự trừ cọc và thu phần còn lại", async ({
  page,
}) => {
  test.setTimeout(120000);
  page.setDefaultTimeout(12000);
  const suffix = String(Date.now()).slice(-8);
  const phone = "09" + suffix,
    name = "Khách thử " + suffix,
    code = "CRM" + suffix;
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const debt = process.env.POS_CUSTOMER_DEBT_ENABLED === "true";
  const prepaid = process.env.POS_PREPAID_CARD_ENABLED === "true";
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  await ensureShift(page);
  // Cọc của những phiếu hẹn khác vẫn nằm trong quỹ sau khi khách thử đã thanh toán.
  const { bookings } = await call<{ bookings: { deposit: number }[] }>(
    page,
    "GET",
    "/api/reservations",
  );
  const held = bookings.filter((b) => b.deposit > 0);
  const balance = held.reduce((sum, b) => sum + b.deposit, 0);
  await page.goto("/quan-ly/khach-hang");
  await button("+ Thêm khách").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Hạn mức nợ (đ)", { exact: true })).toHaveCount(debt ? 1 : 0);
  await dialog.getByLabel("Tên khách").fill(name);
  await dialog.getByLabel("Số điện thoại").fill(phone);
  await dialog.getByLabel("Ghi chú cho thu ngân").fill("Ít đá");
  await button("Lưu khách").click();
  await expect(dialog).toBeHidden();
  await page.getByPlaceholder("Tên, số điện thoại").fill(phone);
  await page.getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  const detail = page.url();
  await expect(button("Công nợ")).toHaveCount(debt ? 1 : 0);
  await expect(button("Thẻ trả trước")).toHaveCount(prepaid ? 1 : 0);
  await page.goto("/quan-ly/tich-diem");
  await expect(page.getByRole("heading", { name: "Hạng thành viên", exact: true })).toBeVisible();
  await expect(page.getByText("Cho phép ghi nợ", { exact: true })).toHaveCount(debt ? 1 : 0);
  await page.goto("/quan-ly/khuyen-mai");
  await button("+ Tạo khuyến mại").click();
  await page.getByLabel("Tên chương trình").fill(code);
  await page.getByText("Chỉ áp dụng khi nhập mã khuyến mại", { exact: true }).click();
  await page.getByLabel("Mã nhập tay").fill(code);
  await button("Lưu và chạy").click();
  await expect(page.getByRole("row").filter({ hasText: code })).toBeVisible();
  async function bookTable(deposit: number, pos = false) {
    if (pos) {
      await openPos(page, SEED.cashier);
      const expected = debt
        ? prepaid
          ? "Thu nợ, thẻ trả trước"
          : "Thu nợ"
        : prepaid
          ? "Thẻ trả trước"
          : "";
      if (expected) await expect(button(expected)).toBeVisible();
      else await expect(page.getByRole("button", { name: /Thu nợ|Thẻ trả trước/i })).toHaveCount(0);
      const setup = await call<{ wallet: { debt: boolean; prepaid: boolean } }>(
        page,
        "GET",
        "/api/pos/setup",
      );
      expect(setup.wallet).toEqual({ debt, prepaid });
      await button("Lịch hẹn").click();
      await expect(page.getByRole("dialog", { name: "Lịch hẹn", exact: true })).toBeVisible();
      await expect(page.locator('a[href^="/quan-ly"]')).toHaveCount(0);
    } else {
      await page.goto("/quan-ly/dat-ban");
    }
    const title = pos ? "Tạo lịch hẹn" : "Tạo phiếu đặt";
    const dialog = page.getByRole("dialog", { name: title, exact: true });
    await button(pos ? "+ Tạo lịch hẹn" : "+ Phiếu đặt").click();
    await dialog.getByPlaceholder("Tên, số điện thoại").fill(phone);
    await dialog.getByRole("button", { name: new RegExp(phone) }).click();
    const table = dialog.getByRole("combobox", { name: "Bàn", exact: true });
    const option = await table.getByRole("option", { name: /^Bàn 11 ·/ }).getAttribute("value");
    await table.selectOption(option!);
    await dialog.getByLabel("Đã nhận cọc (đ)").fill(String(deposit));
    await dialog
      .getByRole("combobox", { name: "Món đặt trước" })
      .selectOption({ label: "Bia Tiger" });
    await button(title).click();
  }
  await bookTable(10000);
  const slip = page.locator("#booking-slip");
  await expect(slip).toContainText(phone);
  await expect(slip).toContainText("10.000");
  await page.emulateMedia({ media: "print" });
  await expect(slip).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Menu quản lý", includeHidden: true }),
  ).toBeHidden();
  for (const format of ["A4", "A5"] as const) {
    const pdf = await page.pdf({ format });
    expect(pdf.toString("latin1").match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
  }
  await page.emulateMedia({ media: "screen" });
  // CRM chỉ xếp lịch; khách tới thì nhận bàn ở màn thu ngân
  await expect(button("Nhận bàn")).toHaveCount(0);
  await page.goto("/thu-ngan");
  await button("Lịch hẹn").click();
  await page
    .getByRole("dialog", { name: "Lịch hẹn", exact: true })
    .getByRole("button", { name: new RegExp(name) })
    .click();
  await button("Nhận bàn").click();
  await expect(page.getByTestId("vung-don")).toContainText("Bia Tiger");
  await page.getByTestId("nut-thanh-toan").click();
  await expect(page.getByTestId("man-thanh-toan")).toContainText("Ít đá");
  const payment = page.getByTestId("man-thanh-toan");
  await payment.getByRole("tab", { name: "Thẻ", exact: true }).click();
  await expect(payment.getByLabel(/Mã chuẩn chi/)).toBeVisible();
  await payment.getByRole("tab", { name: "Tiền mặt", exact: true }).click();
  const walletDialog = page.getByRole("dialog", {
    name: !debt && !prepaid ? "Dùng điểm" : "Thanh toán bằng quyền lợi của khách",
    exact: true,
  });
  if (!debt && !prepaid) {
    await expect(payment).not.toContainText(/ghi nợ|thẻ trả trước/i);
    await button("Dùng điểm").click();
    await expect(
      walletDialog.getByText(/điểm · dùng được|chưa bật tích và đổi điểm/),
    ).toBeVisible();
    await expect(walletDialog).not.toContainText(/nợ|thẻ trả trước/i);
  } else {
    await payment.getByRole("button", { name: /^Điểm,/ }).click();
    await expect(
      walletDialog.getByRole("button", { name: "Dùng điểm", exact: true }),
    ).toBeVisible();
    await expect(button("Ghi nợ")).toHaveCount(debt ? 1 : 0);
    await expect(button("Thẻ trả trước")).toHaveCount(prepaid ? 1 : 0);
  }
  await walletDialog.getByRole("button", { name: "Đóng", exact: true }).last().click();
  await button("Khuyến mại, mã giảm giá").click();
  await dialog.getByPlaceholder("Nhập mã khách cung cấp").fill(code);
  await button("Áp dụng").click();
  await expect(page.getByRole("dialog", { name: "Khuyến mại và mã giảm giá" })).toBeHidden();
  await expect(page.getByTestId("man-thanh-toan")).toContainText(code);
  await page.getByText("Xuất hóa đơn công ty", { exact: true }).click();
  const buyer = page.getByTestId("hoa-don-cong-ty");
  await buyer.getByPlaceholder("0312345678").fill("0312345678");
  await buyer.getByPlaceholder("Công ty TNHH…").fill("Công ty thử CRM");
  const screen = page.getByTestId("man-thanh-toan");
  await expect(screen.getByRole("button", { name: /^Trừ tiền cọc/ })).toHaveCount(0);
  await expect(screen.getByText("Đã đặt cọc", { exact: true }).locator("..")).toContainText(
    "10.000đ",
  );
  const total = Number((await page.getByTestId("tt-tong").innerText()).replace(/\D/g, ""));
  const money = (n: number) => n.toLocaleString("vi-VN") + "đ";
  await expect(page.getByTestId("con-phai-thu")).toHaveText(money(total - 10000));
  for (const key of ["C", "1", "000"]) await button(key).click();
  await page.getByTestId("nut-thu-tien").click();
  await expect(page.getByTestId("cac-khoan-thu")).toContainText("1.000");
  const afterDeposit = money(total - 11000);
  await expect(page.getByTestId("con-phai-thu")).toHaveText(afterDeposit);
  // Mở lại từ danh sách bàn để loại bỏ trạng thái cục bộ của lần thu đầu.
  await page.goto("/thu-ngan");
  await expect(page.locator("[data-ready='1']")).toBeVisible();
  await page.getByRole("tab", { name: "Phòng bàn" }).click();
  await page.getByTestId("ban-Bàn 11").click();
  await page.getByTestId("nut-thanh-toan").click();
  await expect(buyer.getByPlaceholder("0312345678")).toHaveValue("0312345678");
  await expect(buyer.getByPlaceholder("Công ty TNHH…")).toHaveValue("Công ty thử CRM");
  await expect(page.getByTestId("con-phai-thu")).toHaveText(afterDeposit);
  await page.getByTestId("nut-thu-tien").click();
  await expect(page.getByTestId("da-thu-du")).toContainText("Đã đặt cọc");
  await page.goto(detail);
  await expect(page.getByText("Bia Tiger").first()).toBeVisible();

  // Cọc dư: hoàn tất mà không chọn hình thức hoặc nhập tiền tại quầy.
  await bookTable(100000, true);
  await expect(page).toHaveURL(/\/thu-ngan$/);
  await expect(slip).toContainText("100.000");
  const preview = await page.context().newPage();
  try {
    await preview.goto("/thu-ngan");
    await preview.getByTestId("ca-dang-mo").click();
    await preview.getByTestId("mo-ket-ca").click();
    const pending = preview.getByText("Tổng cọc đang giữ", { exact: true }).locator("..");
    await expect(pending.getByRole("definition").first()).toHaveText(money(balance + 100000));
    await expect(pending).toContainText("Khách chưa đến · " + (held.length + 1) + " phiếu có cọc");
  } finally {
    await preview.close();
  }
  await button("Nhận bàn").click();
  await expect(page.getByTestId("vung-don")).toContainText("Bia Tiger");
  await page.getByTestId("nut-thanh-toan").click();
  await expect(page.getByTestId("con-phai-thu")).toHaveText("0đ");
  const gross = Number((await page.getByTestId("tt-tong").innerText()).replace(/\D/g, ""));
  expect(gross).toBeGreaterThan(0);
  await expect(screen.getByRole("tablist", { name: "Hình thức thanh toán" })).toBeHidden();
  await expect(screen).toContainText("Hoàn cọc thừa cho khách " + money(100000 - gross));
  await expect(page.getByTestId("nut-thu-tien")).toContainText("Hoàn tất");
  await page.getByTestId("nut-thu-tien").click();
  await expect(page.getByTestId("da-thu-du")).toContainText(money(100000 - gross));

  // Xem trước kết ca và chi tiết ca phải khớp, không đóng ca dùng chung của các bài khác.
  await page.goto("/thu-ngan");
  await page.getByTestId("ca-dang-mo").click();
  await page.getByTestId("mo-ket-ca").click();
  const deposits = page.getByRole("heading", { name: "Đối soát tiền cọc" }).locator("..");
  await expect(deposits).toContainText("Cọc nhận trong ca");
  await expect(deposits).toContainText("Cọc ca trước đã trừ");
  await expect(deposits).toContainText("Cọc ca này đã trừ");
  await expect(deposits).toContainText("Hoàn cọc tiền mặt");
  await expect(deposits).toContainText("Khách chưa đến · " + held.length + " phiếu có cọc");
  await expect(
    deposits
      .getByText("Tổng cọc đang giữ", { exact: true })
      .locator("..")
      .getByRole("definition")
      .first(),
  ).toHaveText(money(balance));
  const atCounter = await deposits.innerText();
  await expect(page.locator('a[href^="/quan-ly"]')).toHaveCount(0);
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  await page.goto("/quan-ly/hoa-don?tab=ca");
  await page.getByRole("row").filter({ hasText: "Đang mở" }).click();
  await expect(deposits).toHaveText(atCounter, { useInnerText: true });
});
