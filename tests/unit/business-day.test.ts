import { describe, expect, it } from "vitest";
import { businessDay, businessDayRange, isWithinTimeWindow } from "@/lib/business-day";

// Giờ Việt Nam = UTC+7. 01:30 ngày 15/12 giờ VN = 18:30 ngày 14/12 UTC.
const vn = (iso: string) => new Date(`${iso}+07:00`);

describe("T0.10 ngày bán hàng", () => {
  it("01:30 sáng thuộc ngày hôm trước khi giờ cắt là 04:00", () => {
    expect(businessDay(vn("2026-12-15T01:30:00"), "04:00")).toBe("2026-12-14");
  });
  it("sau giờ cắt thuộc ngày hiện tại", () => {
    expect(businessDay(vn("2026-12-15T04:00:00"), "04:00")).toBe("2026-12-15");
    expect(businessDay(vn("2026-12-15T23:59:00"), "04:00")).toBe("2026-12-15");
  });
  it("qua đầu tháng, đầu năm", () => {
    expect(businessDay(vn("2027-01-01T02:00:00"), "03:00")).toBe("2026-12-31");
    expect(businessDay(vn("2026-03-01T00:10:00"), "03:00")).toBe("2026-02-28");
  });
  it("khoảng thời gian của một ngày bán hàng", () => {
    const { start, end } = businessDayRange("2026-12-14", "04:00");
    expect(start.toISOString()).toBe("2026-12-13T21:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-14T21:00:00.000Z");
  });
  it("khung giờ được đăng nhập, kể cả qua nửa đêm", () => {
    expect(isWithinTimeWindow(vn("2026-12-14T10:00:00"), "06:00", "15:00")).toBe(true);
    expect(isWithinTimeWindow(vn("2026-12-14T16:00:00"), "06:00", "15:00")).toBe(false);
    expect(isWithinTimeWindow(vn("2026-12-15T01:00:00"), "15:00", "02:00")).toBe(true);
  });
});
