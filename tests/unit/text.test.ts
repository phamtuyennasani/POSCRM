import { describe, expect, it } from "vitest";
import { matchesSearch, initials } from "@/lib/text";

describe("tìm kiếm không dấu", () => {
  it("gõ 'pho bo' ra 'Phở bò'", () => {
    expect(matchesSearch("Phở bò tái", "pho bo")).toBe(true);
    expect(matchesSearch("Đậu hũ chiên", "dau hu")).toBe(true);
    expect(matchesSearch("Lẩu thái hải sản", "lau ga")).toBe(false);
  });
  it("chữ viết tắt", () => {
    expect(initials("Lẩu thái hải sản")).toBe("LT");
    expect(initials("Mai")).toBe("M");
  });
});
