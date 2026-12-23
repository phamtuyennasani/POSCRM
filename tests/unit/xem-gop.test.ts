import { describe, expect, it } from "vitest";
import { openingView } from "@/lib/branch-scope";
import { mapLimit } from "@/lib/map-limit";
import { flowsOf } from "@/modules/inventory/flows";

// Phần tính thuần của trang Quản lý xem gộp nhiều chi nhánh (quyết định 151, 152)

describe("đọc trăm chi nhánh", () => {
  it("mỗi lúc chỉ đọc vài nơi, kết quả vẫn đúng thứ tự", async () => {
    const items = Array.from({ length: 100 }, (_, i) => i);
    let running = 0;
    let most = 0;
    const out = await mapLimit(items, async (i) => {
      running += 1;
      most = Math.max(most, running);
      // Nơi đứng trước làm lâu hơn nơi đứng sau
      await new Promise((done) => setTimeout(done, i % 5 ? 0 : 3));
      running -= 1;
      return i * 2;
    });
    expect(out).toEqual(items.map((i) => i * 2));
    expect(most).toBe(5);
  });

  it("một nơi lỗi thì báo lỗi, không trả kết quả thiếu; không có nơi nào thì trống", async () => {
    await expect(
      mapLimit([1, 2, 3], async (i) => {
        if (i === 2) throw new Error("hỏng");
        return i;
      }),
    ).rejects.toThrow("hỏng");
    expect(await mapLimit([], async (i) => i)).toEqual([]);
  });

  it("quán một chi nhánh thì báo cáo cũng mở thẳng nơi đó", () => {
    const one = [{ id: "a", code: "CN1" }];
    expect(openingView(one, "report", undefined)).toEqual({ selected: "a", total: true });
    expect(
      openingView([...one, { id: "b", code: "CN2" }], "report", undefined).selected,
    ).toBeNull();
  });
});

describe("sổ quỹ xem tất cả chi nhánh", () => {
  it("cộng phiếu theo loại thu chi, phiếu máy ghi có mã chứng từ thì gộp theo nguồn", () => {
    const rows = flowsOf([
      { source: "PURCHASE", category: "Nhập hàng PN-000001", amount: -500_000 },
      { source: "PURCHASE", category: "Nhập hàng PN-000002", amount: -700_000 },
      { source: "OUT", category: "Tiền điện", amount: -300_000 },
      { source: "OUT", category: "tiền điện ", amount: -200_000 },
      { source: "SHIFT", category: "Mua đá", amount: -50_000 },
      { source: "TRANSFER", category: "Chuyển quỹ", amount: 400_000 },
      { source: "TRANSFER", category: "Chuyển quỹ", amount: -400_000 },
    ]);
    expect(rows).toEqual([
      { name: "Nhập hàng", count: 2, in: 0, out: 1_200_000 },
      { name: "Chuyển quỹ", count: 2, in: 400_000, out: 400_000 },
      { name: "Tiền điện", count: 2, in: 0, out: 500_000 },
      { name: "Mua đá", count: 1, in: 0, out: 50_000 },
    ]);
    expect(flowsOf([])).toEqual([]);
  });
});
