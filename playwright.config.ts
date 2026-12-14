import { defineConfig, devices } from "@playwright/test";

// Kiểm thử luồng (0.1.5). Chạy trên máy chủ đang chạy ở cổng 3000 (pnpm dev) với dữ liệu mẫu.
// Lệnh: pnpm test:e2e
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  timeout: 60_000,
  use: {
    baseURL,
    locale: "vi-VN",
    timezoneId: "Asia/Ho_Chi_Minh",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "may-tinh",
      // Dùng Chrome đã cài trên máy (E2E_CHANNEL=chromium để dùng bản Playwright tải về).
      use: {
        ...devices["Desktop Chrome"],
        channel: process.env.E2E_CHANNEL ?? "chrome",
        viewport: { width: 1366, height: 860 },
      },
    },
  ],
  webServer: {
    command: "pnpm dev",
    url: `${baseURL}/api/health`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
