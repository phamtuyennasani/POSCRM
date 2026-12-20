import { expect, test, type Page } from "@playwright/test";
import { SEED, addProduct, cancelCurrentOrder, freeTable, openPos, openTable } from "./helpers";

// Nhãn trong đơn chỉ hiện bàn chính. Thanh đơn đang mở vẫn cho xem đủ các bàn ghép.
async function expectOrderTables(page: Page, primary: string, ...others: string[]) {
  await expect(page.getByTestId("vung-don").getByRole("heading", { level: 2 })).toHaveText(primary);
  const group = [primary, ...others].join(" + ");
  await expect(
    page.getByRole("navigation", { name: "Đơn đang mở" }).getByTitle(group, { exact: true }),
  ).toBeVisible();
}

test("Mở hai bàn cho một nhóm, ghép thêm sau khi gửi món, chạm bàn phụ vẫn thấy cùng đơn", async ({
  page,
}) => {
  await openPos(page, SEED.cashier);
  for (const table of ["Bàn 7", "Bàn 8", "Bàn 9"]) await freeTable(page, table);
  await page.getByTestId("ban-Bàn 8").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "6", exact: true }).click();
  await dialog.getByRole("button", { name: "Ghép bàn trống" }).click();
  await expect(dialog.getByTestId("ghep-Bàn 8")).toHaveCount(0);
  await dialog.getByRole("searchbox", { name: "Tìm bàn trống" }).fill("ban 7");
  await dialog.getByTestId("ghep-Bàn 7").click();
  await expect(dialog).toContainText("2 bàn · 8 ghế · 1 hóa đơn");
  await expect(dialog.getByTestId("mo-ban")).toContainText("Mở 2 bàn · 6 khách");
  await dialog.getByTestId("mo-ban").click();
  const panel = page.getByTestId("vung-don");
  await expectOrderTables(page, "Bàn 8", "Bàn 7");
  await expect(panel).toContainText("6 khách");
  const code = (await panel.innerText()).match(/DH-\d+/)?.[0];
  expect(code).toBeTruthy();
  await addProduct(page, "DEMO-M01");
  await page.keyboard.press("F10");
  await expect(panel).toContainText("Đã gửi bếp");
  await page.getByRole("tab", { name: "Phòng bàn" }).click();
  await expect(page.getByTestId("ban-Bàn 8")).toContainText("Ghép cùng Bàn 7");
  await expect(page.getByTestId("ban-Bàn 7")).toContainText("Đã gộp vào Bàn 8");
  await page.getByTestId("ban-Bàn 7").click();
  await expect(panel).toContainText(code!);
  await expectOrderTables(page, "Bàn 8", "Bàn 7");
  await page.keyboard.press("Shift+F4");
  await dialog.getByRole("tab", { name: "Ghép bàn" }).click();
  await dialog.getByRole("button", { name: "Gộp đơn đang mở" }).click();
  await expect(dialog).toContainText("Chọn đơn nguồn");
  await dialog.getByRole("button", { name: "Ghép bàn trống" }).click();
  await dialog.getByTestId("ghep-Bàn 9").click();
  await dialog.getByTestId("xac-nhan-ghep-ban-trong").click();
  await expect(dialog).toHaveCount(0);
  await expectOrderTables(page, "Bàn 8", "Bàn 7", "Bàn 9");
  await expect(panel).toContainText(code!);
  await expect(panel).toContainText("6 khách");
  await expect(panel.getByTestId("tong-tien")).toContainText("165.000");
  await cancelCurrentOrder(page);
  await page.getByRole("tab", { name: "Phòng bàn" }).click();
  for (const t of ["Bàn 7", "Bàn 8", "Bàn 9"])
    await expect(page.getByTestId("ban-" + t)).toContainText("Trống");
});

test("Đơn chưa gọi món ghép được bàn trống, tránh ghép nhầm bàn vừa được máy khác mở", async ({
  page,
  browser,
}) => {
  const other = await browser.newPage();
  try {
    await openPos(page, SEED.cashier);
    for (const table of ["Bàn 4", "Bàn 5", "Bàn 6"]) await freeTable(page, table);
    await openPos(other, SEED.manager);
    await openTable(page, "Bàn 4");
    await page.getByTestId("nut-chuyen-ghep").click();
    const dialog = page.getByRole("dialog", { name: "Thao tác bàn" });
    await dialog.getByRole("tab", { name: "Ghép bàn" }).click();
    const submit = dialog.getByTestId("xac-nhan-ghep-ban-trong");
    await expect(submit).toBeDisabled();
    await dialog.getByTestId("ghep-Bàn 5").click();
    await dialog.getByTestId("ghep-Bàn 6").click();
    await expect(submit).toBeEnabled();
    await other.getByRole("tab", { name: "Phòng bàn" }).click();
    await openTable(other, "Bàn 5");
    await expect(dialog.getByRole("alert")).toContainText("Bàn 5 không còn trống");
    await expect(submit).toBeDisabled();
    await dialog.getByRole("button", { name: "Bỏ chọn Bàn 5" }).click();
    await expect(dialog.getByTestId("ghep-Bàn 5")).toHaveCount(0);
    await expect(submit).toContainText("Ghép thêm Bàn 6");
    await submit.click();
    await expect(dialog).toHaveCount(0);
    await expectOrderTables(page, "Bàn 4", "Bàn 6");
    await expect(other.getByTestId("vung-don")).not.toContainText("Bàn 6");
    await cancelCurrentOrder(page);
    await cancelCurrentOrder(other);
  } finally {
    await other.close();
  }
});

test("Từ một bàn ghép thêm hai, chuyển sang cụm mới, đổi riêng một bàn rồi dồn về một bàn", async ({
  page,
}) => {
  await openPos(page, SEED.cashier);
  for (const n of [1, 2, 3, 4, 5, 6, 7]) await freeTable(page, "Bàn " + n);
  await openTable(page, "Bàn 1");
  const panel = page.getByTestId("vung-don");
  const code = (await panel.innerText()).match(/DH-\d+/)?.[0];
  expect(code).toBeTruthy();
  const dialog = page.getByRole("dialog", { name: "Thao tác bàn" });
  const open = async () => {
    await panel.getByTestId("nut-chuyen-ghep").click();
    await expect(dialog).toBeVisible();
  };
  const pick = async (n: number) => {
    await dialog.getByTestId("dich-Bàn " + n).click();
  };
  const send = dialog.getByTestId("xac-nhan-chuyen");
  const move = async (primary: string, ...others: string[]) => {
    await send.click();
    await expect(dialog).toHaveCount(0);
    await expectOrderTables(page, primary, ...others);
    await expect(panel).toContainText(code!);
    await expect(panel).toContainText("Đã gửi bếp");
    await expect(panel.getByTestId("tong-tien")).toContainText("165.000");
  };
  await open();
  await pick(2);
  await pick(3);
  await dialog.getByRole("button", { name: "Ghép thêm 2 bàn" }).click();
  await expect(dialog).toHaveCount(0);
  await expectOrderTables(page, "Bàn 1", "Bàn 2", "Bàn 3");
  await addProduct(page, "DEMO-M01");
  await page.keyboard.press("F10");
  await expect(panel).toContainText("Đã gửi bếp");
  await page.getByRole("tab", { name: "Phòng bàn" }).click();
  await open();
  await expect(dialog.getByRole("button", { name: "Chuyển cả nhóm" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(send).toBeDisabled();
  await pick(5);
  await pick(4);
  await expect(dialog).toContainText("Bàn 5 là bàn chính");
  await expect(send).toContainText("Chuyển sang 2 bàn");
  await move("Bàn 5", "Bàn 4");
  for (const n of [1, 2, 3]) await expect(page.getByTestId("ban-Bàn " + n)).toContainText("Trống");
  await expect(page.getByTestId("ban-Bàn 4")).toContainText("Đã gộp vào Bàn 5");
  await open();
  await pick(7);
  await dialog.getByRole("button", { name: "Chỉ Bàn 4", exact: true }).click();
  await expect(send).toBeDisabled();
  await pick(6);
  await move("Bàn 5", "Bàn 6");
  await expect(page.getByTestId("ban-Bàn 4")).toContainText("Trống");
  await open();
  await pick(7);
  await expect(send).toContainText("Chuyển sang Bàn 7");
  await move("Bàn 7");
  for (const n of [5, 6]) await expect(page.getByTestId("ban-Bàn " + n)).toContainText("Trống");
  await cancelCurrentOrder(page);
});

test("Giữ cả cụm cũ nếu một bàn đích được máy khác nhận, cho phép bỏ chọn rồi chuyển lại", async ({
  page,
  browser,
}) => {
  const other = await browser.newPage();
  try {
    await openPos(page, SEED.cashier);
    for (const n of [1, 2, 3, 4]) await freeTable(page, "Bàn " + n);
    await openPos(other, SEED.manager);
    await page.getByTestId("ban-Bàn 1").click();
    await page.getByRole("button", { name: "Ghép bàn trống" }).click();
    await page.getByTestId("ghep-Bàn 2").click();
    await page.getByTestId("mo-ban").click();
    const panel = page.getByTestId("vung-don");
    await expectOrderTables(page, "Bàn 1", "Bàn 2");
    await page.getByRole("tab", { name: "Phòng bàn" }).click();
    await panel.getByTestId("nut-chuyen-ghep").click();
    const dialog = page.getByRole("dialog", { name: "Thao tác bàn" });
    const confirm = dialog.getByTestId("xac-nhan-chuyen");
    await dialog.getByTestId("dich-Bàn 3").click();
    await dialog.getByTestId("dich-Bàn 4").click();
    await expect(confirm).toBeEnabled();
    await other.getByRole("tab", { name: "Phòng bàn" }).click();
    await openTable(other, "Bàn 3");
    await expect(dialog.getByRole("alert")).toContainText("Bàn 3 không còn trống");
    await expect(confirm).toBeDisabled();
    await expect(dialog.getByRole("button", { name: "Ghép thêm 2 bàn" })).toBeDisabled();
    await expectOrderTables(page, "Bàn 1", "Bàn 2");
    await expect(page.getByTestId("ban-Bàn 4")).toContainText("Trống");
    await dialog.getByRole("button", { name: "Bỏ chọn Bàn 3" }).click();
    await expect(confirm).toContainText("Chuyển sang Bàn 4");
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    await expectOrderTables(page, "Bàn 4");
    await expect(other.getByTestId("vung-don")).toContainText("Bàn 3");
    for (const n of [1, 2]) await expect(page.getByTestId("ban-Bàn " + n)).toContainText("Trống");
    await cancelCurrentOrder(page);
    await cancelCurrentOrder(other);
  } finally {
    await other.close();
  }
});
