import { describe, expect, it } from "vitest";
import { createGate, createKeyedGate } from "@/lib/gate";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("giới hạn số việc chạy cùng lúc", () => {
  it("không quá số cho phép, việc chờ chạy theo thứ tự đến, việc lỗi vẫn nhường chỗ", async () => {
    const run = createGate(2, 1000);
    const order: number[] = [];
    let active = 0;
    let peak = 0;
    const jobs = [0, 1, 2, 3, 4, 5].map((n) =>
      run(async () => {
        order.push(n);
        peak = Math.max(peak, ++active);
        await wait(5);
        active -= 1;
        if (n % 2) throw new Error("hỏng " + n);
        return n;
      }),
    );
    const results = await Promise.allSettled(jobs);
    expect(results.map((r) => r.status)).toEqual([
      "fulfilled",
      "rejected",
      "fulfilled",
      "rejected",
      "fulfilled",
      "rejected",
    ]);
    expect(order).toEqual([0, 1, 2, 3, 4, 5]);
    expect(peak).toBe(2);
    expect(await run(async () => "còn chỗ")).toBe("còn chỗ");
  });

  it("chờ quá lâu thì báo bận và không chạy muộn", async () => {
    const run = createGate(1, 20);
    let late = false;
    const slow = run(() => wait(60));
    await expect(
      run(async () => {
        late = true;
      }),
    ).rejects.toMatchObject({ code: "INTERNAL", message: expect.stringContaining("đang bận") });
    await slow;
    await wait(5);
    expect(late).toBe(false);
    expect(await run(async () => 1)).toBe(1);
  });

  it("cùng khóa thì lần lượt, khác khóa thì không chờ nhau", async () => {
    const run = createKeyedGate(1000);
    const log: string[] = [];
    const job = (key: string, ms: number) =>
      run(key, async () => {
        log.push(key + " vào");
        await wait(ms);
        log.push(key + " ra");
      });
    await Promise.all([job("a", 30), job("a", 1), job("b", 1)]);
    expect(log).toEqual(["a vào", "b vào", "b ra", "a ra", "a vào", "a ra"]);
  });
});
