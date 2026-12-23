import { expect, test } from "@playwright/test";
import {
  SEED,
  addProduct,
  cancelCurrentOrder,
  ensureShift,
  freeTable,
  loginWithPassword,
  openPos,
  openTable,
} from "./helpers";

test("Thanh toán ngay sau gửi bếp, đủ nút thu tiền mặt, chuyển khoản và thẻ trên tablet", async ({
  page,
}) => {
  await openPos(page, SEED.cashier);
  await ensureShift(page);
  await page.reload();
  await expect(page.locator("[data-ready='1']")).toBeVisible();
  await freeTable(page, "Bàn 7");
  await openTable(page, "Bàn 7");
  await addProduct(page, "DEMO-M01");
  await page.getByTestId("mon-DEMO-M01").click();
  await addProduct(page, "DEMO-K01");
  await addProduct(page, "DEMO-B03");
  await page.getByRole("button", { name: /^Gửi bếp/ }).click();
  const toast = page.getByText("Đã gửi bếp 3 món", { exact: true });
  await expect(toast).toBeVisible();
  await expect(page.locator("[data-toast-slot]")).toContainText("Đã gửi bếp 3 món");
  const pay = page.getByTestId("nut-thanh-toan");
  const result = await pay.evaluate((button) => {
    const rect = button.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return !!hit && button.contains(hit);
  });
  expect(result).toBe(true);
  await pay.click();
  await page.setViewportSize({ width: 1024, height: 768 });
  const screen = page.getByTestId("man-thanh-toan");
  await expect(screen.getByTestId("con-phai-thu")).toHaveText("405.000đ");
  const options = screen.getByRole("button", { name: /^\d{1,3}(\.\d{3})+$/ });
  await expect(options.first()).toBeVisible();
  expect(
    await options.evaluateAll((buttons) =>
      buttons
        .filter((b) => b.scrollWidth > b.clientWidth || b.scrollHeight > b.clientHeight)
        .map((b) => b.textContent),
    ),
  ).toEqual([]);
  const collect = screen.getByTestId("nut-thu-tien");
  await expect(collect).toBeInViewport({ ratio: 1 });
  await screen.getByRole("button", { name: "500.000", exact: true }).click();
  await expect(screen.getByTestId("tien-thua")).toHaveText("95.000đ");

  const bank = screen.getByRole("tab", { name: "Chuyển khoản", exact: true });
  const card = screen.getByRole("tab", { name: "Thẻ", exact: true });
  const lastKey = screen.getByRole("button", { name: "+100k", exact: true });
  await bank.click();
  await expect(collect).toBeDisabled();
  await expect(collect).toBeInViewport({ ratio: 1 });
  await expect(lastKey).toBeInViewport({ ratio: 1 });
  await screen.getByText("Tôi đã thấy tiền về tài khoản của quán").click();
  await expect(collect).toBeEnabled();

  await card.click();
  await expect(collect).toBeDisabled();
  await expect(collect).toBeInViewport({ ratio: 1 });
  await expect(lastKey).toBeInViewport({ ratio: 1 });
  const terminals = screen.getByRole("group", { name: "Máy POS" });
  if (await terminals.count()) await terminals.getByRole("button").first().click();
  await screen.getByRole("button", { name: "Visa", exact: true }).click();
  await screen.getByLabel(/Mã chuẩn chi/).fill("A58239");
  await screen.getByLabel(/4 số cuối thẻ/).fill("4826");
  await expect(collect).toBeDisabled();
  await screen.getByText("Máy POS đã in phiếu giao dịch thành công").click();
  await expect(collect).toBeEnabled();
  await expect(collect).toBeInViewport({ ratio: 1 });

  // Đổi hình thức phải xác nhận lại, chưa có khoản nào được ghi nhận.
  await bank.click();
  await expect(collect).toBeDisabled();
  await expect(screen.getByTestId("con-phai-thu")).toHaveText("405.000đ");
  await page.keyboard.press("Escape");
  await expect(screen).toBeHidden();
  await page.getByTestId("nut-tach").click();
  const split = page.getByRole("dialog", { name: "Thao tác bàn" });
  await expect(split.getByTestId("dong-tach")).toHaveCount(3);
  await page.setViewportSize({ width: 360, height: 640 });
  const tabs = split.getByRole("tab");
  await expect(tabs).toHaveCount(5);
  expect(
    await tabs.evaluateAll((items) =>
      items.every((el) => {
        const r = el.getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth && el.scrollHeight <= el.clientHeight + 1;
      }),
    ),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1024, height: 768 });
  await cancelCurrentOrder(page);
});

test("Màn hóa đơn điện thoại giữ điều kiện lọc khi thu gọn", async ({ page }) => {
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/quan-ly/hoa-don");
  const toggle = page.getByRole("button", { name: /^Lọc/ });
  const table = page.getByRole("combobox", { name: "Lọc theo bàn" });
  await expect(table).toBeHidden();
  await toggle.click();
  await table.selectOption({ label: "Bàn 7" });
  await toggle.click();
  await expect(table).toBeHidden();
  await expect(toggle).toContainText("1");
  await toggle.click();
  await expect(table.locator("option:checked")).toHaveText("Bàn 7");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test("Chuông không cho giao lại từ dữ liệu cũ nếu mất kết nối, có thể thử lại", async ({
  page,
}) => {
  // Vẫn còn lời nhắc cũ trên máy trong khi nhân viên khác vừa giao món.
  let state: "waiting" | "offline" | "served" = "waiting";
  await page.route("**/api/pos/notices", async (route) => {
    if (state === "offline") return route.abort("internetdisconnected");
    await route.fulfill({
      json: {
        notices: [
          {
            id: "test-direct-water",
            kind: "KITCHEN_READY",
            title: "Bàn 8 · 1 Nước suối",
            body: "Lấy trực tiếp",
            at: new Date().toISOString(),
            orderId: null,
            orderOpen: true,
            movedTo: null,
            status: state,
          },
        ],
      },
    });
  });
  await openPos(page, SEED.cashier);
  const bell = page.getByRole("button", { name: /^Thông báo/ });
  await expect(bell).toHaveAccessibleName("Thông báo, 1 mới");
  state = "offline";
  await bell.click();
  const panel = page.getByRole("dialog", { name: "Thông báo" });
  await expect(panel.getByRole("alert")).toContainText("Chưa tải được thông báo mới");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(panel).toBeInViewport({ ratio: 1 });
  const serve = panel.getByRole("button", { name: "Đã mang ra" });
  await expect(serve).toHaveCount(0);
  state = "served";
  await panel.getByRole("button", { name: "Thử lại" }).click();
  await expect(panel.getByRole("listitem")).toContainText("Đã mang ra");
  await expect(serve).toHaveCount(0);
});

test("Sửa nhóm trên điện thoại giữ đúng ô nhập và chỉ đóng lớp xác nhận đang mở", async ({
  page,
}) => {
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/quan-ly/topping");
  const open = page.getByRole("button", { name: "Sửa", exact: true }).first();
  await open.click();
  const modal = page.getByRole("dialog", { name: /^Sửa nhóm/ });
  const input = modal.getByPlaceholder("Tên lựa chọn").first();
  await input.fill("Ít đường, thêm đá");
  await expect(input).toBeFocused();
  const remove = modal.getByRole("button", { name: "Xóa nhóm" });
  await expect(remove).toBeInViewport({ ratio: 1 });
  await expect(modal.getByRole("button", { name: "Lưu", exact: true })).toBeInViewport({
    ratio: 1,
  });
  expect(
    await modal.evaluate((el) =>
      Array.from(el.children).every((c) => c.scrollWidth <= c.clientWidth + 1),
    ),
  ).toBe(true);
  await remove.click();
  const confirm = page.getByRole("alertdialog", { name: "Xóa nhóm lựa chọn?" });
  await expect(confirm.getByRole("button", { name: "Quay lại" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(confirm.getByRole("button", { name: "Xóa nhóm" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(confirm.getByRole("button", { name: "Đóng" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(confirm.getByRole("button", { name: "Xóa nhóm" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(confirm).toBeHidden();
  await expect(remove).toBeFocused();
  await expect(input).toHaveValue("Ít đường, thêm đá");
  await page.keyboard.press("Escape");
  await expect(modal).toBeHidden();
  await expect(open).toBeFocused();
});

test("Tìm khách trên điện thoại ẩn kết quả cũ và giữ số khi chuyển sang thêm mới", async ({
  page,
}) => {
  await openPos(page, SEED.cashier);
  await freeTable(page, "Bàn 7");
  await openTable(page, "Bàn 7");
  const requested: string[] = [];
  await page.route("**/api/customers?*", async (route) => {
    const q = new URL(route.request().url()).searchParams.get("q") ?? "";
    requested.push(q);
    if (q === "090" && requested.filter((v) => v === q).length === 1)
      return route.abort("internetdisconnected");
    await route.fulfill({
      json: {
        customers:
          q === "an" ? [{ id: "demo", name: "Minh An", phone: "0900000001", visits: 1 }] : [],
      },
    });
  });
  const open = page.getByRole("button", { name: "Chọn khách", exact: true });
  await open.click();
  await page.setViewportSize({ width: 390, height: 844 });
  const dialog = page.getByRole("dialog", { name: "Gắn khách hàng" });
  const search = dialog.getByRole("textbox", { name: "Tìm khách hàng" });
  await expect(search).toBeFocused();
  await expect(dialog).toContainText("Bàn 7");
  await search.fill("09");
  await expect(dialog.getByRole("status")).toContainText("3 chữ số");
  await search.fill("an");
  await expect(dialog.getByText("Minh An")).toBeVisible();
  await search.fill("090");
  await expect(dialog.getByText("Minh An")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Thử lại" }).click();
  await expect(dialog).toContainText("Không tìm thấy khách phù hợp");
  expect(requested).toEqual(["an", "090", "090"]);
  await dialog.getByRole("button", { name: "Xóa từ khóa" }).click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await search.fill("0900 000 022");
  await dialog.getByRole("button", { name: "Thêm khách mới" }).click();
  const form = page.getByTestId("them-khach");
  await expect(form.getByLabel(/Số điện thoại/)).toHaveValue("0900000022");
  await expect(form.getByLabel(/Tên khách/)).toBeFocused();
  await page.getByRole("button", { name: "Quay lại tìm" }).click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("0900 000 022");
  await page.setViewportSize({ width: 1366, height: 860 });
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
  await cancelCurrentOrder(page);
});

test("Lịch hẹn chia đôi trên máy tính, màn hẹp quay về đúng dòng đã chọn", async ({ page }) => {
  await openPos(page, SEED.cashier);
  const day = "2031-11-25";
  const bookings = Array.from({ length: 18 }, (_, i) => ({
    id: "mau-" + i,
    tableId: i ? "b1" : null,
    table: i ? "Bàn 1" : "",
    customer: { name: "Khách hẹn " + (i + 1), phone: "0900000000" },
    guests: 2,
    startAt: day + "T" + String(i + 5).padStart(2, "0") + ":00:00+07:00",
    endAt: day + "T" + String(i + 6).padStart(2, "0") + ":00:00+07:00",
    duration: 60,
    note: "",
    items: [],
    deposit: i ? 50000 : 0,
    method: i ? "BANK" : null,
  }));
  await page.route("**/api/reservations", (route) =>
    route.fulfill({ json: { bookings, tables: [], products: [] } }),
  );
  const open = page.getByRole("button", { name: "Lịch hẹn", exact: true });
  await open.click();
  const panel = page.getByRole("dialog", { name: "Lịch hẹn", exact: true });
  const date = panel.getByLabel("Ngày xem lịch");
  await date.fill(day);
  const first = panel.getByRole("button", { name: /Khách hẹn 1\b/ });
  const last = panel.getByRole("button", { name: /Khách hẹn 18/ });
  const slip = panel.locator("#booking-slip");
  const arrive = panel.getByRole("button", { name: "Nhận bàn", exact: true });
  await expect(first).toBeVisible();
  await expect(slip).toContainText("Chờ xếp bàn");
  await expect(arrive).toBeDisabled();
  // Bỏ qua chiều rộng thanh cuộn trên Windows.
  for (const width of [1366, 768]) {
    await page.setViewportSize({ width, height: 768 });
    const left = await first.boundingBox(),
      right = await slip.boundingBox();
    expect(Math.abs(left!.width - right!.width)).toBeLessThan(20);
    expect(left!.x + left!.width).toBeLessThanOrEqual(right!.x);
    await expect(arrive).toBeInViewport({ ratio: 1 });
  }
  await page.setViewportSize({ width: 390, height: 740 });
  await expect(slip).toBeHidden();
  await last.scrollIntoViewIfNeeded();
  const y = (await last.boundingBox())!.y;
  await last.click();
  await expect(first).toBeHidden();
  await expect(slip).toContainText("Khách hẹn 18");
  await expect(slip).toContainText("50.000");
  await expect(arrive).toBeEnabled();
  await panel.getByRole("button", { name: "Nhận cọc", exact: true }).click();
  const deposit = page.getByRole("dialog", { name: "Nhận thêm cọc" });
  await expect(deposit.getByRole("combobox")).toHaveValue("BANK");
  await expect(deposit.getByRole("combobox")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(deposit).toBeHidden();
  await expect(slip).toBeVisible();
  await panel.getByRole("button", { name: "Danh sách lịch hẹn" }).click();
  await expect(last).toBeFocused();
  expect(Math.abs((await last.boundingBox())!.y - y)).toBeLessThan(2);
  await expect(date).toHaveValue("25/11/2031");
  await panel.getByRole("button", { name: "Ngày sau" }).click();
  await expect(panel).toContainText("Chưa có lịch hẹn");
  await expect(panel.getByRole("button", { name: /Tạo lịch hẹn/ })).toHaveCount(1);
  await panel.getByRole("button", { name: "+ Tạo lịch hẹn", exact: true }).click();
  await expect(page.getByRole("button", { name: "Tạo lịch hẹn", exact: true })).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(date).toBeVisible();
  await panel.getByRole("button", { name: "Ngày trước" }).click();
  await expect(first).toBeVisible();
  await page.setViewportSize({ width: 1366, height: 860 });
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
});

test("Quản lý người dùng bằng bàn phím và giữ đúng nhãn cột khi thu hẹp bảng", async ({ page }) => {
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  await page.goto("/quan-ly/nguoi-dung");
  const edit = page.getByRole("button", {
    name: "Sửa người dùng " + SEED.cashier.name,
    exact: true,
  });
  await expect(edit).toBeVisible();
  const row = page.getByRole("row").filter({ has: edit });
  await expect(row).toHaveCSS("display", "table-row");
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(row).toHaveCSS("display", "grid");
  const role = row.locator('td[data-label="Vai trò"]');
  await expect(role).toContainText("Thu ngân");
  expect(await role.evaluate((el) => getComputedStyle(el, "::before").content)).toContain(
    "Vai trò",
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await edit.press("Enter");
  const dialog = page.getByRole("dialog", { name: /Sửa người dùng/ });
  await expect(dialog.getByLabel("Tên hiển thị")).toBeFocused();
  await expect(dialog.getByRole("button", { name: "Lưu", exact: true })).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(edit).toBeFocused();
});

test("Hồ sơ khách tự đổi từ hai cột sang một cột và không mất dữ liệu nhập", async ({ page }) => {
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  await page.goto("/quan-ly/khach-hang");
  await page.getByRole("button", { name: "+ Thêm khách" }).click();
  const dialog = page.getByRole("dialog", { name: "Thêm khách" });
  const name = dialog.getByLabel("Tên khách");
  const phone = dialog.getByLabel("Số điện thoại");
  await name.fill("Khách thử giao diện");
  await phone.fill("0901234567");
  const birthday = dialog.getByLabel("Ngày sinh");
  await birthday.fill("1994-11-23");
  await birthday.blur();
  await expect(birthday).toHaveValue("23/11/1994");
  // Hộp thoại đang trượt vào thì hai ô được đo ở hai thời điểm khác nhau
  await dialog.evaluate((el) =>
    Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)),
  );
  const at = async () => Promise.all([name.boundingBox(), phone.boundingBox()]);
  const [left, right] = await at();
  expect(left!.y).toBe(right!.y);
  expect(left!.width).toBeCloseTo(right!.width, 0);
  await page.setViewportSize({ width: 320, height: 640 });
  const [first, second] = await at();
  expect(first!.x).toBe(second!.x);
  expect(second!.y).toBeGreaterThan(first!.y + first!.height);
  await dialog.getByLabel("Ghi chú cho thu ngân").fill("Gần cửa sổ");
  await expect(dialog.getByRole("button", { name: "Lưu khách" })).toBeInViewport();
  await expect(name).toHaveValue("Khách thử giao diện");
  await expect(phone).toHaveValue("0901234567");
  await expect(birthday).toHaveValue("23/11/1994");
  expect(
    await dialog.locator(".dialog-body").evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await dialog.getByRole("button", { name: "Hủy", exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

test("Ô ngày trong hộp thoại: chọn bằng chuột và bàn phím, Esc chỉ đóng lịch", async ({ page }) => {
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  await page.goto("/quan-ly/khach-hang");
  await page.getByRole("button", { name: "+ Thêm khách" }).click();
  const dialog = page.getByRole("dialog", { name: "Thêm khách" });
  const birthday = dialog.getByLabel("Ngày sinh");
  const calendar = page.getByRole("dialog", { name: "Chọn ngày" });
  await birthday.click();
  await calendar.getByLabel("Chọn năm").selectOption("1950");
  await calendar.getByLabel("Chọn tháng").selectOption({ label: "Tháng 2" });
  await calendar.getByRole("button", { name: "Thứ Ba, ngày 28 tháng 02 năm 1950" }).click();
  await expect(calendar).toBeHidden();
  await expect(birthday).toBeFocused();
  await expect(birthday).toHaveValue("28/02/1950");
  await birthday.press("ArrowDown");
  await expect(
    calendar.getByRole("button", { name: /28 tháng 02 năm 1950, đã chọn/ }),
  ).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(birthday).toHaveValue("01/03/1950");
  await birthday.click();
  await expect(calendar).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(calendar).toBeHidden();
  await expect(dialog).toBeVisible();
  // Gõ sai thì trở lại ngày đang có, không lưu nhầm sang ngày khác.
  await birthday.fill("31/02/1950");
  await birthday.blur();
  await expect(birthday).toHaveValue("01/03/1950");
  await birthday.click();
  await calendar.getByRole("button", { name: "Xóa", exact: true }).click();
  await expect(birthday).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("Thêm cỡ món trên điện thoại vẫn thấy giá, nút lưu và lựa chọn hàng", async ({ page }) => {
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  await page.setViewportSize({ width: 360, height: 700 });
  await page.goto("/quan-ly/mon");
  const all = page.getByRole("checkbox", { name: "Chọn tất cả món đang hiển thị" });
  await expect(all).toBeVisible();
  const choice = page.locator("tbody").getByRole("checkbox").first();
  await expect(choice).toBeVisible();
  const size = await choice.boundingBox();
  expect(size!.height).toBe(size!.width);
  await page.getByRole("button", { name: "+ Thêm món" }).click();
  const dialog = page.getByRole("dialog", { name: "Thêm món" });
  await dialog.getByRole("button", { name: "Thêm cỡ" }).click();
  await dialog.getByLabel("Tên cỡ 1").fill("Lớn");
  await dialog.getByLabel("Giá cỡ 1").fill("125000");
  await expect(dialog.getByLabel("Giá cỡ 1")).toHaveValue("125.000");
  expect(
    await dialog.locator(".dialog-body").evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await expect(dialog.getByRole("button", { name: "Lưu thay đổi" })).toBeInViewport();
  await dialog.getByRole("button", { name: "Bỏ cỡ" }).click();
  await expect(dialog.getByLabel("Tên cỡ 1")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(all).toBeVisible();
});
