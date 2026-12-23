import { expect, request, test, type APIRequestContext } from "@playwright/test";
import { call, loginWithPassword, openPos, SEED } from "./helpers";

// 8B Trạm in trên Chrome: ghép trạm, chọn máy in trạm tìm thấy, in thử, xử lý phiếu bị giữ lại.
// Bài này đóng vai chương trình Windows bằng cách gọi đúng các địa chỉ của nó.

interface Ticket {
  key: string;
  title: string;
  printer: { windows: string | null };
  data: string;
}

/** Một lần hỏi việc như chương trình thật; hỏi tiếp tới khi có phiếu. */
async function nextTicket(station: APIRequestContext) {
  for (let i = 0; i < 5; i++) {
    const r = await station.post("/api/tram-in/lay", { data: { version: "1.0.0", holding: [] } });
    expect(r.ok(), await r.text()).toBe(true);
    const { tickets } = (await r.json()) as { tickets: Ticket[] };
    if (tickets.length) return tickets[0];
  }
  throw new Error("Trạm chờ mãi không thấy phiếu");
}
const report = (station: APIRequestContext, result: object) =>
  station.post("/api/tram-in/ket-qua", { data: { results: [result] } });

test("ghép trạm, dùng máy in tìm thấy, in thử, rồi thu ngân cho in lại phiếu bị giữ", async ({
  page,
  baseURL,
  browser,
}) => {
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  await page.goto("/quan-ly/khu-che-bien");
  const card = page.getByTestId("tram-in");
  const name = `Quầy ${Date.now() % 100000}`;
  const printer = `XP-80C ${name}`;
  await card.getByRole("button", { name: "+ Thêm trạm in" }).click();
  // Hộp thoại luôn nói rõ trạm thuộc chi nhánh nào, chọn sẵn nơi đang làm việc
  await expect(
    page.getByRole("dialog", { name: "Thêm trạm in" }).getByLabel("Chi nhánh"),
  ).toHaveValue(/^.{26}$/);
  await page.getByLabel("Tên trạm").fill(name);
  await page.getByRole("button", { name: "Lấy mã ghép" }).click();
  const code = (await page.getByTestId("ma-ghep").textContent())!.trim();
  expect(code).toMatch(/^[2-9A-Z]{4}-[2-9A-Z]{4}$/);

  const paired = await page.request.post("/api/tram-in/ghep", {
    data: { code, computer: "PC-QUAY", version: "1.0.0" },
  });
  const { key } = (await paired.json()) as { key: string };
  const station = await request.newContext({
    baseURL,
    extraHTTPHeaders: { authorization: `TramIn ${key}` },
  });
  let printerId = "";
  let agentId = "";
  try {
    await station.post("/api/tram-in/may-in", {
      data: { devices: [{ kind: "windows", name: printer, detail: "USB001" }] },
    });
    // Mã được dùng thì hộp thoại tự chuyển sang báo xong
    const dialog = page.getByRole("dialog", { name: "Đã ghép xong" });
    await expect(dialog).toContainText("PC-QUAY");
    await dialog.getByRole("button", { name: "Xong", exact: true }).click();

    await card.getByRole("button", { name: "Dùng máy này" }).click();
    const form = page.getByRole("dialog", { name: "Thêm máy in" });
    await expect(form.getByLabel("Tên máy in")).toHaveValue(printer);
    await expect(form.getByLabel("Nối qua")).toHaveValue(/^.{26}$/);
    await expect(form.getByLabel("Cổng")).toHaveCount(0);
    await form.getByRole("button", { name: "Lưu" }).click();
    await expect(form).toHaveCount(0);
    await expect(card.getByText("Máy in tìm thấy, chưa khai báo")).toHaveCount(0);
    const { printers } = await call<{ printers: { id: string; name: string; agentId: string }[] }>(
      page,
      "GET",
      "/api/admin/printers",
    );
    const saved = printers.find((p) => p.name === printer)!;
    [printerId, agentId] = [saved.id, saved.agentId];

    // In thử tới tay trạm
    const waiting = nextTicket(station);
    await expect(card.getByText("Đang nối", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "In thử", exact: true }).last().click();
    const ticket = await waiting;
    expect(ticket.printer.windows).toBe(printer);
    expect(Buffer.from(ticket.data, "base64").subarray(0, 2)).toEqual(Buffer.from([0x1b, 0x40]));
    await report(station, { key: ticket.key, ok: true });
    await expect(page.getByText("Hoạt động", { exact: true }).last()).toBeVisible();

    // Máy tính tắt giữa lúc in: phiếu dừng lại hỏi thu ngân
    const second = nextTicket(station);
    await page.getByRole("button", { name: "In thử", exact: true }).last().click();
    const cut = await second;
    await report(station, { key: cut.key, ok: false, unsure: true });
    const pos = await (await browser.newContext()).newPage();
    await openPos(pos, SEED.cashier);
    await pos.getByRole("button", { name: "1 phiếu chưa in" }).click();
    const held = pos.getByRole("dialog", { name: "Máy in" });
    await expect(held).toContainText("có thể phiếu đã ra giấy");
    const again = nextTicket(station);
    await held.getByRole("button", { name: "In lại" }).click();
    expect((await again).key).toBe(cut.key.replace(/:0$/, ":1"));
    await report(station, { key: (await again).key, ok: true });
    await expect(pos.getByRole("button", { name: /phiếu chưa in/ })).toHaveCount(0);
    await pos.context().close();

    // Gỡ trạm: khóa hết hiệu lực ngay
    await card.getByRole("button", { name: "Gỡ", exact: true }).click();
    await page.getByRole("button", { name: "Gỡ trạm" }).click();
    await expect(card.getByText(name)).toHaveCount(0);
    agentId = "";
    const refused = await station.post("/api/tram-in/lay", { data: {} });
    expect(refused.status()).toBe(401);
  } finally {
    // Trả lại như cũ cho các bài sau
    if (agentId) await page.request.delete(`/api/admin/print-agents/${agentId}`);
    if (printerId)
      await call(page, "PUT", `/api/admin/printers/${printerId}`, {
        name: printer,
        host: "file",
        purposes: [],
        active: false,
      });
    await station.dispose();
  }
});
