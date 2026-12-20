import { expect, test } from "@playwright/test";
import { SEED, loginWithPassword } from "./helpers";

test("Chọn từng món, chọn hết và lọc tới danh sách rỗng bằng bàn phím", async ({ page }) => {
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  await page.goto("/quan-ly/mon");
  const all = page.getByRole("checkbox", { name: "Chọn tất cả món đang hiển thị" });
  const rows = page.locator("tbody").getByRole("checkbox");
  await expect(all).toBeEnabled();
  await expect(all).toHaveCSS("appearance", "none");
  await rows.first().press("Space");
  await expect(rows.first()).toBeChecked();
  await expect(all).toBeChecked({ indeterminate: true });
  await all.press("Space");
  await expect(all).toBeChecked();
  await expect(all).toBeFocused();
  await expect(all).toHaveCSS("outline-style", "solid");
  await expect(rows.last()).toBeChecked();
  await all.press("Space");
  await expect(all).not.toBeChecked();
  await expect(rows.first()).not.toBeChecked();
  await page.getByPlaceholder("Tìm tên món, mã món").fill("khong-co-mon-987654321");
  await expect(all).toBeDisabled();
  await expect(all).not.toBeChecked({ indeterminate: true });
});

test("Ô chọn trong form, khu bếp và công tắc hoạt động khi bấm nhãn hoặc nhấn Space", async ({
  page,
}) => {
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  await page.goto("/quan-ly/dat-mon");
  const enabled = page.getByRole("checkbox", { name: /Mở trang đặt món/ });
  await expect(enabled).toHaveCSS("appearance", "none");
  const before = await enabled.isChecked();
  await page.getByText("Mở trang đặt món trong mạng nội bộ").click();
  await expect(enabled).toBeChecked({ checked: !before });
  expect(
    await enabled.evaluate((el: HTMLInputElement) => new FormData(el.form!).has(el.name)),
  ).toBe(!before);
  await enabled.press("Space");
  await expect(enabled).toBeChecked({ checked: before });

  await page.goto("/bep/cai-dat");
  const zone = page.getByRole("checkbox", { name: "Bếp nóng" });
  await expect(zone).toHaveCSS("appearance", "none");
  const active = await zone.isChecked();
  await zone.press("Space");
  await expect(zone).toBeChecked({ checked: !active });
  const awake = page.getByRole("switch", { name: "Giữ màn hình luôn sáng" });
  const initial = await awake.getAttribute("aria-checked");
  await awake.press("Space");
  await expect(awake).toHaveAttribute("aria-checked", String(initial !== "true"));
});

test("Khách chọn món thêm và đổi cách thanh toán bằng phím mũi tên trên màn hình hẹp", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.route("**/api/guest", (route) =>
    route.fulfill({
      json: {
        name: "Quán",
        table: "Bàn 7",
        area: "Tầng 1",
        dictionary: {},
        items: [
          {
            id: "tea",
            name: "Trà đào",
            category: "Nước",
            price: 45000,
            variants: [],
            groups: [
              {
                id: "extra",
                name: "Chọn thêm",
                min: 0,
                max: 1,
                options: [{ id: "peach", name: "Đào miếng", price: 10000 }],
              },
            ],
          },
        ],
      },
    }),
  );
  await page.goto("/khach#ma=kiem-tra");
  await page.getByRole("button", { name: /Trà đào/ }).click();
  await page.getByRole("checkbox", { name: /Đào miếng/ }).check();
  await page.getByRole("button", { name: /Thêm vào giỏ.*55\.000/ }).click();
  await page.getByRole("button", { name: /Giỏ món/ }).click();
  const later = page.getByRole("radio", { name: /Trả sau/ });
  const transfer = page.getByRole("radio", { name: /Chuyển khoản/ });
  await expect(later).toHaveCSS("appearance", "none");
  await expect(later).toBeChecked();
  await later.press("ArrowDown");
  await expect(transfer).toBeChecked();
  await expect(transfer).toBeFocused();
  await expect(later).not.toBeChecked();
  await page.getByText(/Trả sau, cùng hóa đơn/).click();
  await expect(later).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("Esc đóng danh sách đang mở trước khi đóng hộp thoại", async ({ page }) => {
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  await page.goto("/quan-ly/lich-lam-viec");
  await page.getByRole("button", { name: "+ Nhân viên", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const login = dialog.getByRole("combobox", { name: "Tài khoản đăng nhập" });
  await expect(login).toHaveCSS("appearance", /^(base-select|none)$/);
  test.skip(
    !(await page.evaluate(
      () => CSS.supports("appearance: base-select") && CSS.supports("selector(::picker(select))"),
    )),
    "Thiết bị dùng bộ chọn hệ thống",
  );
  await login.click();
  await expect(dialog.locator("select:open")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(dialog.locator("select:open")).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(login).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});
