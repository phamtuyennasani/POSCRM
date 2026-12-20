import "dotenv/config";
import { test, expect } from "@playwright/test";
import { businessDay, localParts } from "../../src/lib/business-day";
import { loginWithPassword, SEED, openPos, call } from "./helpers";

const qrEnabled = process.env.POS_QR_ATTENDANCE_ENABLED === "true";

test("Chấm công theo cấu hình ở màn đăng nhập và menu Chủ quán, thu ngân chỉ làm việc trong POS", async ({
  page,
}) => {
  await page.goto("/dang-nhap");
  await expect(page.getByLabel("Tên đăng nhập")).toBeVisible();
  const link = page.locator('a[href="/cham-ca"]');
  await expect(link).toHaveCount(qrEnabled ? 1 : 0);
  await openPos(page, SEED.cashier);
  await page.locator(".pos-bar").getByRole("button", { name: /Mai/ }).click();
  await expect(page.getByRole("button", { name: "Đăng xuất" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Phiếu lương của tôi" })).toHaveCount(0);
  await expect(link).toHaveCount(0);
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  await page.goto("/thu-ngan");
  await page.locator("[data-ready='1']").waitFor();
  await page.locator(".pos-bar").getByRole("button", { name: /Minh/ }).click();
  await expect(page.getByRole("link", { name: "Phiếu lương của tôi" })).toBeVisible();
  await expect(link).toHaveCount(qrEnabled ? 1 : 0);
});

// Thiết bị video ảo của Chromium, không yêu cầu quyền trên webcam thật.
test.use({
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
});
const clockScenario = qrEnabled
  ? "Chấm công bằng điện thoại, duyệt thiết bị, chụp lại và đối chiếu ảnh tại quầy"
  : "Tắt chấm công QR, giữ bảng công thủ công và khóa URL cũ";
test(clockScenario, async ({ page, browser }) => {
  test.setTimeout(90000);
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  if (!qrEnabled) {
    await page.goto("/quan-ly/cham-cong");
    await expect(page.getByRole("button", { name: "Chấm công hàng loạt" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "QR chấm công" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Thiết bị cá nhân" })).toHaveCount(0);
    await expect(page.getByRole("columnheader", { name: "Đối chiếu" })).toHaveCount(0);
    for (const path of ["/cham-ca?qr=1", "/api/admin/staff/clock?qr=1", "/api/admin/staff/clock"]) {
      expect((await page.request.get(path)).status()).toBe(404);
    }
    expect((await page.request.post("/api/clock", { data: { op: "scan" } })).status()).toBe(404);
    return;
  }
  const { users } = await call<{ users: { roleCode: string; roleId: string }[] }>(
    page,
    "GET",
    "/api/admin/users",
  );
  const username = "qr" + Date.now(),
    name = "An " + username.slice(-6),
    pin = "4629";
  const roleId = users.find((u) => u.roleCode === "WAITER")!.roleId;
  const { id: userId } = await call<{ id: string }>(page, "POST", "/api/admin/users", {
    username,
    displayName: name,
    roleId,
    loginMethod: "PIN",
    secret: pin,
  });
  const staff = async (body: unknown) =>
    (await call<{ id: string }>(page, "POST", "/api/admin/staff", body)).id;
  const day = businessDay(new Date(), "00:00"),
    am = localParts(new Date()).hour < 12;
  const employeeId = await staff({ op: "employee", userId, name, joined: day, title: "Phục vụ" });
  const shiftId = await staff({
    op: "shift",
    name: "Ca " + name,
    start: am ? "00:00" : "12:00",
    end: am ? "11:59" : "23:59",
    window: 30,
  });
  const id = await staff({ op: "assign", employeeId, shiftId, day });
  await page.goto("/quan-ly/cham-cong?day=" + day);
  const qr = page.getByRole("img", { name: "QR chấm công tại quầy" });
  await expect(qr).toBeVisible();
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    // Mỗi lần chạy có khung hình thử riêng. Chrome phát cùng ảnh mở đầu khi
    // khởi động lại camera ảo, ảnh trùng sẽ bị POS từ chối như trên máy thật.
    await phone.addInitScript((label) => {
      let count = 0;
      navigator.mediaDevices.getUserMedia = async () => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 360;
        const ctx = canvas.getContext("2d")!;
        const stream = canvas.captureStream(10);
        const draw = () => {
          ctx.fillStyle = "#244f45";
          ctx.fillRect(0, 0, 360, 360);
          ctx.fillStyle = "white";
          ctx.font = "20px sans-serif";
          ctx.fillText("Camera thử " + label, 16, 170);
          ctx.fillText("Ảnh số " + count, 16, 205);
        };
        count++;
        draw();
        requestAnimationFrame(draw);
        return stream;
      };
    }, name);
    await phone.goto("/cham-ca?qr=1");
    await expect(phone.getByText("Quét QR đang hiển thị tại quầy")).toBeVisible();
    await expect(phone.getByLabel("PIN cá nhân")).toHaveCount(0);
    const scan = async () => {
      const read = () =>
        call<{ code: string; remaining: number }>(page, "GET", "/api/admin/staff/clock?qr=1");
      let token = await read();
      if (token.remaining < 4500) {
        await expect.poll(async () => (await read()).code, { timeout: 7000 }).not.toBe(token.code);
        token = await read();
      }
      await phone.goto("/cham-ca#" + token.code);
      await expect(phone.getByText("Đã quét mã tại quầy")).toBeVisible();
      await phone.getByLabel("Tên đăng nhập").fill(username);
      await phone.getByLabel("PIN cá nhân").fill(pin);
      await phone.getByRole("button", { name: "Xem ca làm việc" }).click();
    };
    await scan();
    await expect(phone.getByText("Chờ quản lý duyệt thiết bị")).toBeVisible();
    await expect(phone.getByRole("button", { name: "Vào ca" })).toHaveCount(0);
    const code = await phone.locator("strong").innerText();
    await page.getByRole("button", { name: "Làm mới thiết bị và bảng công" }).click();
    const device = page.getByRole("listitem").filter({ hasText: code });
    await expect(device).toContainText(name);
    await device.getByRole("button", { name: "Duyệt", exact: true }).click();
    await page.getByRole("button", { name: "Đã đối chiếu, duyệt máy" }).click();
    await expect(device.getByRole("button", { name: "Thu hồi" })).toBeVisible();
    await phone.getByRole("button", { name: "Kiểm tra lại" }).click();
    await phone.getByRole("button", { name: "Vào ca" }).click();
    const snap = phone.getByRole("button", { name: "Chụp ảnh", exact: true });
    await snap.click();
    await expect(phone.getByRole("img", { name: "Ảnh vừa chụp" })).toBeVisible();
    await phone.getByRole("button", { name: "Chụp lại" }).click();
    await snap.click();
    await phone.getByRole("button", { name: "Xác nhận vào ca" }).click();
    await expect(phone.getByRole("status")).toContainText("Đã chấm vào ca");
    await expect(phone.locator("video")).toHaveCount(0);
    await page.reload();
    await page.getByRole("button", { name: "Xem ảnh chấm công của " + name }).click();
    const img = page.getByRole("img", { name: "Ảnh vào ca" });
    await expect
      .poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth))
      .toBeGreaterThan(179);
    const src = await img.getAttribute("src");
    expect((await phone.request.get(src!)).status()).toBe(401);
    await page.keyboard.press("Escape");
    await scan();
    await expect(phone.getByRole("button", { name: "Ra ca" })).toBeVisible();
    await device.getByRole("button", { name: "Thu hồi" }).click();
    await page.getByRole("button", { name: "Xác nhận thu hồi" }).click();
    await expect(device).toHaveCount(0);
    await scan();
    await expect(
      phone.getByRole("alert").filter({ hasText: "Thiết bị đã bị thu hồi" }),
    ).toBeVisible();
    await staff({ op: "mark", ids: [id], status: "WORK" });
  } finally {
    await phone.close();
  }
});
