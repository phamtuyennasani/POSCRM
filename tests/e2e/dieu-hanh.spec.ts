import { test, expect } from "@playwright/test";
import {
  SEED,
  openPos,
  loginWithPassword,
  ensureShift,
  call,
  freeTable,
  openTable,
  addProduct,
} from "./helpers";
import { businessDay } from "../../src/lib/business-day";

test("Quản lý xem báo cáo, hoàn hóa đơn và xếp lịch nhân viên hoàn toàn tại POS", async ({
  page,
}) => {
  test.setTimeout(105000);
  const suffix = Date.now().toString().slice(-7),
    employee = "Nam " + suffix,
    shift = "Trưa " + suffix;
  const today = businessDay(new Date(), "00:00");
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  await call(page, "POST", "/api/admin/staff", {
    op: "employee",
    name: employee,
    title: "Phục vụ",
    userId: null,
    joined: today,
  });
  await openPos(page, SEED.manager);
  await ensureShift(page);
  await page.reload();
  await page.locator("[data-ready='1']").waitFor();
  await freeTable(page, "Bàn 7");
  await openTable(page, "Bàn 7");
  await addProduct(page, "DEMO-B03");
  const code = (await page.getByTestId("vung-don").innerText()).match(/DH-\d+/)?.[0];
  expect(code).toBeTruthy();
  await page.getByRole("button", { name: /^Gửi bếp/ }).click();
  await page.getByTestId("nut-thanh-toan").click();
  await page.getByTestId("nut-thu-tien").click();
  await expect(page.getByTestId("da-thu-du")).toBeVisible();
  await page.goto("/thu-ngan");
  await page.locator("[data-ready='1']").waitFor();
  const btn = (name: string) => page.getByRole("button", { name, exact: true });
  await btn("Điều hành ca").click();
  const desk = page.getByRole("dialog", { name: "Điều hành ca", exact: true });
  await expect(desk.getByTestId("doanh-thu-bao-cao")).toBeVisible();
  await desk.getByRole("button", { name: "Hoàn tiền", exact: true }).click();
  const ticket = desk.getByRole("listitem").filter({ hasText: code! });
  await ticket.getByRole("button", { name: "Hoàn tiền", exact: true }).click();
  const refund = page.getByRole("dialog", { name: /Hoàn tiền hóa đơn/ });
  await refund.getByRole("button", { name: "Hoàn toàn bộ phần còn lại" }).click();
  await refund.getByLabel("Lý do hoàn tiền").fill("Khách trả lại nước");
  await refund.getByRole("button", { name: /^Hoàn tiền ·/ }).click();
  await expect(ticket).toContainText("Đã hoàn đủ");
  await page.setViewportSize({ width: 768, height: 1024 });
  await btn("Lịch làm việc").click();
  const week = desk.getByRole("table", { name: "Lịch làm việc trong tuần" });
  await expect(week.getByRole("columnheader")).toHaveCount(8);
  await expect(week.getByRole("columnheader", { name: /^CN / })).toBeInViewport({ ratio: 1 });
  await btn("Tạo ca làm việc").click();
  const create = page.getByRole("dialog", { name: "Tạo ca làm việc", exact: true });
  await create.getByLabel("Tên ca").fill(shift);
  await create.getByRole("button", { name: "Lưu" }).click();
  await btn("Xếp ca " + employee + " " + today).click();
  const assign = page.getByRole("dialog", { name: "Xếp ca", exact: true });
  const option = await assign
    .getByRole("option", { name: new RegExp(shift) })
    .getAttribute("value");
  await assign.getByRole("combobox").selectOption(option!);
  await assign.getByRole("button", { name: "Lưu" }).click();
  await expect(desk.getByRole("row").filter({ hasText: employee })).toContainText(shift);
  await expect(page).toHaveURL(/\/thu-ngan$/);
  await expect(page.locator('a[href^="/quan-ly"]')).toHaveCount(0);
  await btn("Kết ca").click();
  await expect(page.getByRole("checkbox", { name: "In phiếu bàn giao ca" })).toBeVisible();
});
