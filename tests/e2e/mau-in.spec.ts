import { expect, test } from "@playwright/test";
import { loginWithPassword, SEED } from "./helpers";

test("Mẫu in hiển thị đủ năm loại phiếu, giữ tỷ lệ ảnh khi đổi khổ giấy", async ({ page }) => {
  await loginWithPassword(page, SEED.owner.name, SEED.owner.password);
  await page.goto("/quan-ly/mau-in");
  const preview = page.getByTestId("template-preview");
  for (const name of ["Hóa đơn", "Tạm tính", "Phiếu bếp", "Phiếu hủy món", "Phiếu bàn giao ca"]) {
    await page.getByRole("tab", { name, exact: true }).click();
    for (const [paper, dots] of [
      [80, 576],
      [58, 384],
    ]) {
      await page.getByRole("button", { name: `${paper}mm`, exact: true }).click();
      await expect(preview).toHaveJSProperty("naturalWidth", dots);
      await expect(preview).toHaveAttribute("alt", `Xem trước mẫu ${name.toLowerCase()}`);
      // Chiều cao của phiếu dài phải cuộn được, không ép ảnh theo chiều cao của khung.
      const error = await preview.evaluate((img: HTMLImageElement) =>
        Math.abs(img.clientHeight - (img.clientWidth * img.naturalHeight) / img.naturalWidth),
      );
      expect(error).toBeLessThan(2);
    }
  }
});
