import { test, expect } from "@playwright/test";
import {
  SEED,
  addProduct,
  call,
  cancelCurrentOrder,
  freeTable,
  loginWithPassword,
  loginWithPin,
  openPos,
  openTable,
} from "./helpers";

// Màn hình bếp (2.3): thu ngân gửi bếp, màn bếp hiện ngay (M2.3); bếp báo xong một suất, thu ngân
// thấy đúng trạng thái mà không phải tải lại (T2.7).

test("T2.7 bếp báo xong từng suất, thu ngân thấy ngay; màn bếp nhận món trong 2 giây", async ({
  browser,
}) => {
  const table = "Bàn 10";
  const a = await browser.newContext();
  const b = await browser.newContext();
  const pos = await a.newPage();
  const kitchen = await b.newPage();

  await loginWithPin(kitchen, SEED.kitchen.name, SEED.kitchen.pin);
  await expect(kitchen).toHaveURL(/\/bep/);
  await expect(kitchen.getByRole("group", { name: "Cách xem" })).toBeVisible();

  await openPos(pos, SEED.cashier);
  await freeTable(pos, table);
  await openTable(pos, table);
  await addProduct(pos, "DEMO-M01"); // Bò lúc lắc
  await pos.getByTestId("mon-DEMO-M01").click(); // cùng món nháp thì cộng số lượng: 2 phần
  await pos.getByRole("button", { name: /^Gửi bếp/ }).click();
  await expect(pos.getByText("Đã gửi bếp 1 món")).toBeVisible();

  // Màn bếp hiện bàn vừa gửi trong vòng 2 giây, không cần tải lại
  const card = kitchen.getByRole("article").filter({ hasText: table }).first();
  await expect(card).toBeVisible({ timeout: 2_000 });
  await expect(card).toContainText("Bò lúc lắc");
  await kitchen.getByRole("combobox", { name: "Lọc theo bàn" }).selectOption(table);

  await card.getByRole("button", { name: "Xong 1 suất" }).click();
  await expect(pos.getByTestId("vung-don")).toContainText("Đang làm · xong 1/2", {
    timeout: 5_000,
  });
  await card.getByRole("button", { name: /^Xong cả/ }).click();
  await expect(pos.getByTestId("vung-don")).toContainText("Xong · chờ mang ra", {
    timeout: 5_000,
  });

  const ready = kitchen.getByRole("complementary", { name: "Chờ mang ra" });
  await expect(ready).toContainText(table);
  await ready.getByRole("button", { name: "Đã mang ra" }).click();
  await expect(pos.getByTestId("vung-don")).toContainText("Đã ra món", { timeout: 5_000 });
  await expect(ready).not.toContainText(table);

  await cancelCurrentOrder(pos);
  // Hủy đơn đã gửi bếp: màn bếp hiện báo hủy
  await expect(kitchen.getByRole("alert").filter({ hasText: table }).first()).toBeVisible({
    timeout: 5_000,
  });
  await a.close();
  await b.close();
});

test("ẩn nước khi đang làm đơn, thu ngân giao ngay hoặc xác nhận từ chuông", async ({
  browser,
}) => {
  const table = "Bàn 8";
  const a = await browser.newContext();
  const b = await browser.newContext();
  const pos = await a.newPage();
  const manager = await b.newPage();
  await loginWithPassword(manager, SEED.owner.name, SEED.owner.password);
  const products = await call<{ id: string; name: string; hidden: boolean }[]>(
    manager,
    "GET",
    "/api/kitchen/products",
  );
  const water = products.find((p) => p.name === "Nước suối")!;
  const toggle = (hidden: boolean) =>
    call(manager, "POST", "/api/kitchen/hidden", { productId: water.id, hidden });
  try {
    if (water.hidden) await toggle(false);
    await manager.goto("/bep/cai-dat");
    await openPos(pos, SEED.cashier);
    await freeTable(pos, table);
    await openTable(pos, table);
    await addProduct(pos, "DEMO-M01");
    await addProduct(pos, "DEMO-B03");
    await pos.getByRole("button", { name: /^Gửi bếp/ }).click();
    const panel = pos.getByTestId("vung-don");
    const direct = panel.getByRole("region", { name: "Lấy trực tiếp" });
    await expect(pos.getByText("Đã gửi bếp 2 món")).toBeVisible();
    await expect(direct).toHaveCount(0);

    await manager.getByRole("button", { name: "+ Thêm món" }).click();
    await manager.getByLabel("Tìm món để ẩn").fill("nuoc suoi");
    await manager.getByRole("button", { name: /Nước suối.*Ẩn/ }).click();
    await expect(manager.getByRole("button", { name: "Bỏ ẩn Nước suối" })).toBeVisible();
    await expect(direct).toContainText("Chờ mang ra");
    await expect(direct).not.toContainText("Đã gửi bếp");
    await expect(direct).not.toContainText("Bò lúc lắc");
    const serve = direct.getByRole("button", { name: "Đã mang ra Nước suối" });
    // Món lấy trực tiếp có đủ tác vụ tại chỗ. Không gửi nhắc bếp cho nước.
    const quick = direct.getByRole("group", { name: "Tác vụ cho Nước suối" });
    await pos.setViewportSize({ width: 1024, height: 768 });
    await expect(quick.getByRole("button")).toHaveText([
      "Đã mang ra",
      "Giá",
      "Trả lại",
      "Ưu tiên",
      "Mang về",
      "Hủy",
    ]);
    expect(
      await quick.getByRole("button").evaluateAll((buttons) => {
        const row = buttons[0].getBoundingClientRect();
        return buttons.every((b) => {
          const r = b.getBoundingClientRect();
          return (
            Math.abs(r.top - row.top) < 1 &&
            b.scrollWidth <= b.clientWidth + 1 &&
            b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
          );
        });
      }),
    ).toBe(true);
    await pos.getByRole("button", { name: "Lịch sử gửi bếp" }).click();
    const history = pos.getByRole("dialog", { name: "Lịch sử gửi bếp" });
    await expect(history.getByText("Gửi bếp lần 1")).toBeVisible();
    const tickets = history.getByRole("region", { name: "Phiếu bếp" });
    const states = history.getByRole("region", { name: "Trạng thái món" });
    await expect(tickets.getByRole("button", { name: /In lại phiếu Bếp nóng/ })).toBeVisible();
    await expect(states.getByRole("button", { name: "Nhắc bếp Bò lúc lắc" })).toBeVisible();
    await expect(states.getByRole("button", { name: "Nhắc bếp Nước suối" })).toHaveCount(0);
    await expect(states.getByRole("button", { name: "Đã mang ra Nước suối" })).toBeInViewport({
      ratio: 1,
    });
    const left = await tickets.boundingBox();
    const right = await states.boundingBox();
    expect(left!.x + left!.width).toBeLessThanOrEqual(right!.x);
    await pos.setViewportSize({ width: 360, height: 640 });
    await expect(history).toBeInViewport({ ratio: 1 });
    expect(
      await history.evaluate((el) =>
        [...el.querySelectorAll("section")].every((s) => s.scrollWidth <= s.clientWidth + 1),
      ),
    ).toBe(true);
    await pos.keyboard.press("Escape");
    await pos.setViewportSize({ width: 1024, height: 768 });
    await quick.getByRole("button", { name: "Trả lại Nước suối" }).click();
    const verify = pos.getByRole("dialog", { name: "Kiểm đồ · Nước suối" });
    await expect(verify).toBeVisible();
    await pos.keyboard.press("Escape");
    await expect(verify).toBeHidden();
    await expect(quick.getByRole("button", { name: "Trả lại Nước suối" })).toBeFocused();
    await serve.click();
    await pos.setViewportSize({ width: 1366, height: 860 });
    await expect(direct).toContainText("Đã ra món");
    await expect(serve).toHaveCount(0);
    await expect(pos.getByTestId("tong-tien")).toContainText("175.000");

    await addProduct(pos, "DEMO-B03");
    await pos.getByRole("button", { name: /^Gửi bếp/ }).click();
    await expect(serve).toBeVisible();
    await expect(pos.getByText(table + " · 1 Nước suối").first()).toBeVisible();
    await pos.getByRole("button", { name: /^Thông báo/ }).click();
    const alerts = pos.getByRole("dialog", { name: "Thông báo" });
    const row = alerts
      .getByRole("listitem")
      .filter({ hasText: table + " · 1 Nước suối" })
      .first();
    await expect(row).toContainText("Lấy trực tiếp");
    await row.getByRole("button", { name: "Đã mang ra" }).click();
    await expect(serve).toHaveCount(0);
    await alerts.getByRole("button", { name: "Đóng thông báo" }).click();
    await expect(direct.getByText("Đã ra món")).toHaveCount(2);
    await expect(pos.getByTestId("tong-tien")).toContainText("185.000");
    // Gọi thêm rồi trả lại chai chưa mở, tránh chuông nhắc phục vụ giao lần nữa.
    await addProduct(pos, "DEMO-B03");
    await pos.getByRole("button", { name: /^Gửi bếp/ }).click();
    await expect(serve).toBeVisible();
    await direct.getByRole("button", { name: "Thao tác Nước suối" }).first().click();
    await pos.getByRole("button", { name: /^Kiểm đồ/ }).click();
    await pos
      .getByRole("dialog", { name: "Kiểm đồ · Nước suối" })
      .getByRole("button", { name: "Trả lại 1", exact: true })
      .click();
    await expect(direct).toContainText("Đã trả hết");
    await expect(serve).toHaveCount(0);
    await expect(pos.getByTestId("tong-tien")).toContainText("185.000");
    await pos.getByRole("button", { name: /^Thông báo/ }).click();
    await expect(row).toContainText("Khách đã trả hết");
    await expect(row.getByRole("button", { name: "Đã mang ra" })).toHaveCount(0);
    await alerts.getByRole("button", { name: "Đóng thông báo" }).click();
    const board = await call<{ items: { name: string; where: string }[] }>(
      manager,
      "GET",
      "/api/kitchen",
    );
    expect(board.items.filter((i) => i.where === table).map((i) => i.name)).toEqual(["Bò lúc lắc"]);
    await cancelCurrentOrder(pos);
  } finally {
    await toggle(water.hidden);
    await a.close();
    await b.close();
  }
});

test("Chủ quán tắt màn bếp khi POS đang mở, chốt bằng F10 và bật lại không gửi trùng", async ({
  browser,
  page: manager,
}) => {
  const kitchen = await browser.newPage();
  const pos = await browser.newPage();
  const table = "Bàn 9";
  await loginWithPassword(manager, SEED.owner.name, SEED.owner.password);
  await manager.goto("/quan-ly/cai-dat");
  await manager.getByRole("tab", { name: "Gọi món, bếp" }).click();
  const screen = manager.getByRole("switch", { name: "Dùng màn hình bếp" });
  const save = manager.getByRole("button", { name: "Lưu", exact: true });
  const entry = manager.getByRole("link", { name: "Mở màn bếp" }).first();
  await expect(screen).toBeChecked();
  await expect(entry).toBeVisible();
  try {
    await loginWithPin(kitchen, SEED.kitchen.name, SEED.kitchen.pin);
    await expect(kitchen.getByRole("group", { name: "Cách xem" })).toBeVisible();
    await openPos(pos, SEED.cashier);
    await freeTable(pos, table);
    await openTable(pos, table);
    await addProduct(pos, "DEMO-M01");
    await screen.click();
    await save.click();
    await expect(save).toBeDisabled();
    await expect(entry).toHaveCount(0);
    const disabled = kitchen.getByRole("heading", { name: "Màn hình bếp đã tắt" });
    await expect(disabled).toBeVisible();
    await expect(kitchen.getByRole("group", { name: "Cách xem" })).toHaveCount(0);
    expect((await kitchen.request.get("/api/kitchen")).status()).toBe(403);
    await kitchen.goto("/bep/cai-dat");
    await expect(disabled).toBeVisible();
    await kitchen.goto("/bep");
    await expect(disabled).toBeVisible();

    const panel = pos.getByTestId("vung-don");
    await expect(panel.getByRole("button", { name: /^Chốt món/ })).toBeVisible();
    await pos.keyboard.press("F1");
    const keys = pos.getByRole("dialog", { name: "Phím tắt thu ngân" });
    await expect(keys).toContainText("Chốt món");
    await pos.keyboard.press("Escape");
    await expect(keys).toHaveCount(0);
    await pos.keyboard.press("F10");
    await expect(panel).toContainText("Chờ phục vụ");
    await expect(panel.getByRole("button", { name: /Nhắc bếp/ })).toHaveCount(0);
    await panel.getByRole("button", { name: "Lịch sử chốt món" }).click();
    const history = pos.getByRole("dialog", { name: "Lịch sử chốt món" });
    await expect(history.getByRole("button", { name: /In lại phiếu Bếp nóng/ })).toBeVisible();
    await expect(history.getByRole("button", { name: "Đã mang ra Bò lúc lắc" })).toBeVisible();
    await pos.keyboard.press("Escape");
    await expect(history).toHaveCount(0);

    await screen.click();
    await save.click();
    await expect(entry).toBeVisible();
    await expect(kitchen.getByRole("group", { name: "Cách xem" })).toBeVisible();
    await expect(panel.getByRole("button", { name: /^Gửi bếp/ })).toBeVisible();
    await expect(panel).toContainText("Chờ phục vụ");
    await addProduct(pos, "DEMO-B03");
    await pos.keyboard.press("F10");
    const cards = kitchen.getByRole("article").filter({ hasText: table });
    await expect(cards.filter({ hasText: "Nước suối" }).first()).toBeVisible();
    await expect(cards.filter({ hasText: "Bò lúc lắc" })).toHaveCount(0);
    await panel.getByRole("button", { name: "Đã mang ra Bò lúc lắc" }).click();
    await expect(panel).toContainText("Đã ra món");
    await cancelCurrentOrder(pos);
  } finally {
    await call(manager, "PUT", "/api/admin/settings", { "kitchen.screenEnabled": true });
    await kitchen.close();
    await pos.close();
  }
});

test("Tắt in phiếu bếp toàn quán khi POS và bếp đang mở, vẫn nhận món và không in dồn", async ({
  browser,
  page: manager,
}) => {
  const pos = await browser.newPage();
  const kitchen = await browser.newPage();
  const table = "Bàn 8";
  await loginWithPassword(manager, SEED.owner.name, SEED.owner.password);
  const printSettings = manager.getByRole("link", { name: "Cài đặt in phiếu bếp" });
  await manager.goto("/quan-ly/khu-che-bien");
  await printSettings.click();
  const printing = manager.getByRole("switch", { name: "In phiếu bếp toàn quán" });
  const screen = manager.getByRole("switch", { name: "Dùng màn hình bếp" });
  const save = manager.getByRole("button", { name: "Lưu", exact: true });
  const toggle = async () => {
    await printing.click();
    await save.click();
    await expect(save).toBeDisabled();
    await expect(screen).toBeChecked();
  };
  await expect(printing).toBeChecked();
  try {
    await loginWithPin(kitchen, SEED.kitchen.name, SEED.kitchen.pin);
    await expect(kitchen.getByRole("group", { name: "Cách xem" })).toBeVisible();
    await openPos(pos, SEED.cashier);
    await freeTable(pos, table);
    await openTable(pos, table);
    await addProduct(pos, "DEMO-M01");
    await pos.keyboard.press("F10");
    const card = kitchen
      .getByRole("article")
      .filter({ hasText: table })
      .filter({ hasText: "Bò lúc lắc" })
      .first();
    const cookPrint = card.getByRole("button", { name: /In lại phiếu bếp/ });
    await expect(cookPrint).toBeVisible();
    const panel = pos.getByTestId("vung-don");
    const history = pos.getByRole("dialog", { name: "Lịch sử gửi bếp" });
    await panel.getByRole("button", { name: "Lịch sử gửi bếp" }).click();
    await expect(history.getByText("Đã in", { exact: true })).toBeVisible();
    const reprint = history.getByRole("button", { name: /In lại phiếu/ });
    await expect(reprint).toHaveCount(1);

    await toggle();
    await expect(history).toContainText("Đang tắt in phiếu bếp toàn quán");
    await expect(reprint).toHaveCount(0);
    await expect(cookPrint).toHaveCount(0);
    await expect(card).toBeVisible();
    await manager.goto("/quan-ly/khu-che-bien");
    await expect(manager.getByText("Đang tắt in phiếu bếp toàn quán.")).toBeVisible();
    await printSettings.click();
    await expect(printing).not.toBeChecked();
    await pos.keyboard.press("Escape");
    await expect(history).toHaveCount(0);
    await addProduct(pos, "DEMO-B03");
    await pos.keyboard.press("F10");
    await expect(
      kitchen
        .getByRole("article")
        .filter({ hasText: table })
        .filter({ hasText: "Nước suối" })
        .first(),
    ).toBeVisible();
    await pos.keyboard.press("Shift+F3");
    await expect(history.getByText("Đã in", { exact: true })).toHaveCount(1);
    await expect(history.getByText("Không in theo cài đặt")).toHaveCount(1);
    await expect(reprint).toHaveCount(0);

    await toggle();
    await expect(cookPrint).toBeVisible();
    await expect(reprint).toHaveCount(2);
    await expect(history.getByText("Không in theo cài đặt")).toHaveCount(1);
    await history.getByRole("button", { name: /In lại phiếu Quầy bar/ }).click();
    await expect(history.getByText("Đã in", { exact: true })).toHaveCount(2);
    await pos.keyboard.press("Escape");
    await expect(history).toHaveCount(0);
    await cancelCurrentOrder(pos);
  } finally {
    await call(manager, "PUT", "/api/admin/settings", { "kitchen.printEnabled": true });
    await pos.close();
    await kitchen.close();
  }
});
