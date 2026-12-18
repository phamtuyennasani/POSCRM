import { describe, expect, it } from "vitest";
import { formatSpan } from "@/lib/format";
import {
  compareRates,
  hourText,
  periodDays,
  periodFromSearch,
  presetOf,
  presetPeriod,
} from "@/modules/reports/ops-shared";

// Phần tính thuần của báo cáo vận hành (2.10)

describe("kỳ báo cáo", () => {
  it("nút chọn nhanh ra đúng ngày, kể cả qua năm", () => {
    expect(presetPeriod("7d", "2026-12-18")).toEqual({ from: "2026-12-12", to: "2026-12-18" });
    expect(presetPeriod("month", "2026-12-18")).toEqual({ from: "2026-12-01", to: "2026-12-18" });
    expect(presetPeriod("last", "2027-01-05")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(presetPeriod("last", "2028-03-31")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
  });

  it("nhận ra kỳ đang xem thuộc nút nào", () => {
    expect(presetOf({ from: "2026-12-12", to: "2026-12-18" }, "2026-12-18")).toBe("7d");
    expect(presetOf({ from: "2026-12-11", to: "2026-12-18" }, "2026-12-18")).toBe("custom");
    // Ngày đầu tháng: "Hôm nay" và "Tháng này" là một, ưu tiên "Hôm nay"
    expect(presetOf({ from: "2026-12-01", to: "2026-12-01" }, "2026-12-01")).toBe("today");
  });

  it("kỳ trên địa chỉ trang sai, ngược hoặc dài hơn một năm thì bỏ qua", () => {
    expect(periodFromSearch({ tu: "2026-12-01", den: "2026-12-18" })).toEqual({
      from: "2026-12-01",
      to: "2026-12-18",
    });
    expect(periodFromSearch({})).toBeNull();
    expect(periodFromSearch({ tu: "2026-12-18", den: "2026-12-01" })).toBeNull();
    expect(periodFromSearch({ tu: "2024-01-01", den: "2026-12-01" })).toBeNull();
    expect(periodFromSearch({ tu: "abc", den: "2026-12-01" })).toBeNull();
    expect(periodDays({ from: "2026-12-01", to: "2026-12-18" })).toBe(18);
  });

  it("giờ và khoảng thời gian viết ra chữ", () => {
    expect(hourText("23")).toBe("23:00 – 00:00");
    expect(formatSpan(45)).toBe("45 phút");
    expect(formatSpan(180)).toBe("3 giờ");
    expect(formatSpan(306)).toBe("5 giờ 06 phút");
    expect(formatSpan(95 * 60 + 6)).toBe("3 ngày 23 giờ");
    expect(formatSpan(48 * 60)).toBe("2 ngày");
  });
});

describe("so tỷ lệ của một người với phần còn lại của quán", () => {
  it("gấp từ ngưỡng và có từ 3 lần mới đánh dấu", () => {
    const rows = [
      { base: 1_000_000, count: 3, amount: 60_000 }, // 6%
      { base: 2_000_000, count: 4, amount: 40_000 }, // 2%
    ];
    const [a, b] = compareRates(rows, 2);
    expect(a.times).toBeCloseTo(3);
    expect(a.high).toBe(true);
    expect(b.high).toBe(false);
    expect(compareRates(rows, 3.5)[0].high).toBe(false);
    expect(compareRates([{ ...rows[0], count: 2 }, rows[1]], 2)[0].high).toBe(false);
  });

  it("chỉ một người hủy thì đánh dấu người đó; quán một người thì không so", () => {
    const [a, b] = compareRates(
      [
        { base: 1_000_000, count: 3, amount: 60_000 },
        { base: 1_000_000, count: 0, amount: 0 },
      ],
      2,
    );
    expect(a).toEqual({ times: null, high: true });
    expect(b).toEqual({ times: null, high: false });
    expect(compareRates([{ base: 1_000_000, count: 9, amount: 500_000 }], 2)).toEqual([
      { times: null, high: false },
    ]);
  });
});
