import { describe, expect, it } from "vitest";
import { displayText, normalizeLang } from "@/lib/display-text";

describe("0.8.5 lớp chữ hiển thị cho khách", () => {
  const dish = {
    name: "Phở bò tái",
    description: "Nước dùng hầm 12 giờ",
    translations: { en: { name: "Rare beef pho" } },
  };

  it("mặc định tiếng Việt", () => {
    expect(displayText(dish, "name")).toBe("Phở bò tái");
    expect(displayText(dish, "name", "vi-VN")).toBe("Phở bò tái");
  });

  it("có bản dịch thì dùng bản dịch, thiếu thì quay về tiếng Việt", () => {
    expect(displayText(dish, "name", "en")).toBe("Rare beef pho");
    expect(displayText(dish, "description", "en")).toBe("Nước dùng hầm 12 giờ");
    expect(displayText({ name: "Trà đá" }, "name", "en")).toBe("Trà đá");
  });

  it("ngôn ngữ chưa hỗ trợ thì dùng tiếng Việt", () => {
    expect(normalizeLang("fr")).toBe("vi");
    expect(normalizeLang("ja-JP")).toBe("ja");
    expect(displayText(dish, "name", "ja")).toBe("Phở bò tái");
  });
});
