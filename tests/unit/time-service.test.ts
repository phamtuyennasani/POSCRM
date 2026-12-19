import { it, expect } from "vitest";
import { quoteTime, clockConfig, type Timer } from "@/modules/extensions/time";
const at = (h: string) => Date.parse("2026-12-19T" + h + ":00+07:00") / 1000;
const base: Timer = {
  ...clockConfig.parse({ kind: "TIMED", hourly: 60000 }),
  base: 0,
  zone: "Asia/Ho_Chi_Minh",
};
const calc = (minutes: number, config: Partial<Timer> = {}) =>
  quoteTime(
    { ...base, ...config },
    [{ start: at("17:30"), end: null }],
    at("17:30") + minutes * 60,
  );
it("T6A.1 tách 17:30–19:10 theo giá 60.000 và 90.000 mỗi giờ", () => {
  const r = calc(100, { block: 1, bands: [{ at: 1080, hourly: 90000 }] });
  expect(r.segments.map((x) => x.amount)).toEqual([30000, 105000]);
  expect(r.total).toBe(135000);
});
it("T6A.2 khối 15 phút, chỉ làm tròn một lần", () => {
  expect(calc(61)).toMatchObject({ billed: 4500, total: 75000 });
  expect(calc(60).total).toBe(60000);
  expect(calc(0).total).toBe(0);
});
it("T6A.3 hai lần chạy cộng 20 phút không cộng thời gian dừng", () => {
  const t = at("17:30");
  expect(
    quoteTime(
      base,
      [
        { start: t, end: t + 600 },
        { start: t + 3600, end: null },
      ],
      t + 4200,
    ),
  ).toMatchObject({ elapsed: 1200, billed: 1800, total: 30000 });
});
it("T6A.4 combo miễn 120 phút, tính 40 phút vượt", () => {
  expect(calc(160, { base: 250000, free: 120, block: 1 })).toMatchObject({
    total: 290000,
    fee: 40000,
  });
  expect(calc(120, { free: 120 }).fee).toBe(0);
});
it("qua nửa đêm áp dụng giá cơ sở của ngày kế tiếp", () => {
  const start = at("23:40");
  expect(
    quoteTime(
      { ...base, block: 1, bands: [{ at: 1080, hourly: 120000 }] },
      [{ start, end: null }],
      start + 1800,
    ).total,
  ).toBe(50000);
});
