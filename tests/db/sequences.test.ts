import { beforeAll, describe, expect, it } from "vitest";
import { nextSequence } from "@/modules/sequences/sequences";
import { ensureSeed } from "./helpers";

// T0.3 Bộ đếm mã chứng từ: 50 yêu cầu cùng lúc không trùng số
describe("T0.3 bộ đếm mã chứng từ", () => {
  let branchId = "";
  beforeAll(async () => {
    branchId = (await ensureSeed()).branch.id;
  });

  it("50 yêu cầu cùng lúc không trùng, liên tục từ 1 tới 50", async () => {
    const results = await Promise.all(
      Array.from({ length: 50 }, () => nextSequence(branchId, "TEST", "20261214")),
    );
    expect(new Set(results).size).toBe(50);
    expect([...results].sort((a, b) => a - b)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
  });

  it("mỗi ngày đếm lại từ 1, các loại chứng từ độc lập", async () => {
    expect(await nextSequence(branchId, "TEST", "20261215")).toBe(1);
    expect(await nextSequence(branchId, "OTHER", "20261214")).toBe(1);
  });
});
