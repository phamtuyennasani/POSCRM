import { describe, expect, it } from "vitest";
import { newId, idTime, isId } from "@/lib/id";

// T0.2 ULID: không trùng khi sinh 100.000 mã; sắp xếp được theo thời gian
describe("T0.2 mã ULID", () => {
  it("không trùng và tăng dần", () => {
    const ids: string[] = [];
    for (let i = 0; i < 100_000; i++) ids.push(newId());
    expect(new Set(ids).size).toBe(100_000);
    const sorted = [...ids].sort();
    expect(sorted).toEqual(ids);
    expect(ids.every(isId)).toBe(true);
  });

  it("đọc lại được thời điểm tạo", () => {
    const before = Date.now();
    const id = newId();
    const t = idTime(id).getTime();
    expect(t).toBeGreaterThanOrEqual(before - 1);
    expect(t).toBeLessThanOrEqual(Date.now() + 1);
  });
});
