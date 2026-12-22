import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";
import { SEED, openPos } from "./helpers";

// Chặng 8A trên Chrome: vào bằng tên miền qua HTTPS, máy mới chờ duyệt, quản lý duyệt ở màn thu ngân.
// Chỉ chạy khi máy chủ thử có POS_STAFF_HOST=quan.localhost và POS_EDGE_SECRET.
const HOST = process.env.POS_STAFF_HOST ?? "";
const EDGE = process.env.POS_EDGE_SECRET ?? "";
let gateway: https.Server;
let dir = "";
let site = "";

test.skip(!HOST.endsWith(".localhost") || EDGE.length < 32, "cần máy chủ thử có tên miền");

// Thay cho Caddy: đặt lại các tiêu đề giống scripts/vps/poscrm-vps.sh rồi chuyển vào phần mềm.
test.beforeAll(async ({}, info) => {
  const app = new URL(info.project.use.baseURL!);
  dir = mkdtempSync(path.join(tmpdir(), "poscrm-https-"));
  const key = path.join(dir, "k.pem");
  const cert = path.join(dir, "c.pem");
  execFileSync("openssl", [
    ...["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1"],
    ...["-keyout", key, "-out", cert, "-subj", `/CN=${HOST}`],
  ]);
  gateway = https.createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
    const from = req.socket.remoteAddress ?? "";
    const headers = {
      ...req.headers,
      "x-pos-edge": EDGE,
      "x-forwarded-proto": "https",
      "x-forwarded-for": [req.headers["x-forwarded-for"], from].filter(Boolean).join(", "),
    };
    const up = http.request(
      { host: app.hostname, port: app.port, path: req.url, method: req.method, headers },
      (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers);
        r.pipe(res);
      },
    );
    up.on("error", () => res.destroy());
    res.on("close", () => up.destroy());
    req.pipe(up);
  });
  await new Promise<void>((ok) => gateway.listen(0, "127.0.0.1", ok));
  site = `https://${HOST}:${(gateway.address() as AddressInfo).port}`;
});
test.afterAll(() => {
  gateway?.closeAllConnections();
  gateway?.close();
  if (dir) rmSync(dir, { recursive: true });
});

async function signIn(page: Page, username: string, secret: string) {
  await page.getByLabel("Tên đăng nhập", { exact: true }).fill(username);
  await page.getByLabel("Mật khẩu hoặc mã PIN", { exact: true }).fill(secret);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
}

test("Máy mới chờ duyệt, quản lý duyệt ở Điều hành ca, thu hồi là bị đẩy ra ngay", async ({
  page: manager,
  browser,
}) => {
  await openPos(manager, SEED.manager);
  const away = await browser.newContext({ ignoreHTTPSErrors: true, locale: "vi-VN" });
  const page = await away.newPage();
  await page.goto(site + "/quan-ly");
  await expect(page).toHaveURL(site + "/dang-nhap");
  await signIn(page, SEED.cashier.username, SEED.cashier.pin);
  const wait = page.getByRole("status").filter({ hasText: "Chờ quản lý duyệt máy này" });
  await expect(wait).toBeVisible();
  const code = (await wait.innerText()).match(/\d{3} \d{3}/)![0];
  if (process.env.ANH_CHUP)
    await page.screenshot({ path: `${process.env.ANH_CHUP}/cho-duyet.png` });

  // Màn thu ngân của quản lý báo ngay, không phải tải lại
  await manager.getByRole("button", { name: /Điều hành ca, \d+ máy chờ duyệt/ }).click();
  const desk = manager.getByRole("dialog", { name: "Điều hành ca", exact: true });
  const row = desk.getByRole("listitem").filter({ hasText: code });
  await expect(row).toContainText(SEED.cashier.name);
  if (process.env.ANH_CHUP) {
    await manager.screenshot({ path: `${process.env.ANH_CHUP}/duyet-may.png` });
  }
  await row.getByRole("button", { name: "Duyệt", exact: true }).click();
  // Duyệt xong thì chuyển xuống "Máy đang dùng", không còn hiện mã
  await expect(row).toHaveCount(0);

  await expect(page.getByText("Máy đã được duyệt.")).toBeVisible({ timeout: 10_000 });
  await signIn(page, SEED.cashier.username, SEED.cashier.pin);
  await page.waitForURL(site + "/thu-ngan");
  await expect(page.locator("[data-ready='1']")).toBeVisible();
  await expect(page.getByText("Trực tuyến", { exact: true })).toBeVisible();
  const sid = (await away.cookies()).find((c) => c.name === "poscrm_sid")!;
  expect(sid).toMatchObject({ secure: true, httpOnly: true, sameSite: "Lax" });

  await manager.reload();
  await manager.getByRole("button", { name: "Điều hành ca", exact: true }).click();
  await desk.getByRole("button", { name: "Duyệt máy", exact: true }).click();
  const active = desk
    .getByRole("listitem")
    .filter({ hasText: SEED.cashier.name })
    .filter({ has: manager.getByRole("button", { name: "Thu hồi" }) })
    .first();
  await active.getByRole("button", { name: "Thu hồi" }).click();
  await manager
    .getByRole("dialog", { name: /^Thu hồi/ })
    .getByRole("button", { name: "Thu hồi", exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp("/dang-nhap"), { timeout: 10_000 });
  await signIn(page, SEED.cashier.username, SEED.cashier.pin);
  await expect(wait).toContainText(code);
  await away.close();
});

test("Trang Kết nối, thiết bị có danh sách máy, không còn khung địa chỉ và mã QR", async ({
  page,
}) => {
  await page.goto("/dang-nhap");
  await signIn(page, SEED.owner.username, SEED.owner.password);
  await page.waitForURL((u) => u.pathname !== "/dang-nhap");
  await page.goto("/quan-ly/he-thong?tab=ket-noi");
  await expect(page.getByRole("heading", { name: "Máy chờ duyệt" })).toBeVisible();
  await expect(page.getByText("Thử cập nhật tức thời")).toBeVisible();
  await expect(page.getByText("Địa chỉ máy chủ cho các thiết bị")).toHaveCount(0);
  await expect(page.getByRole("img", { name: /Mã QR/ })).toHaveCount(0);
  if (process.env.ANH_CHUP)
    await page.screenshot({ path: `${process.env.ANH_CHUP}/ket-noi.png`, fullPage: true });
  await page.goto("/quan-ly/he-thong?tab=sao-luu");
  await expect(page.getByText("Bản sao ngoài VPS", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Chép ra ổ cứng ngoài")).toHaveCount(0);
});
