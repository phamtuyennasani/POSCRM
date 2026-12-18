import { describe, expect, it } from "vitest";
import {
  applyFormula,
  classifyChoice,
  mayOverlap,
  minutesToNextChange,
  mismatchOf,
  resolvePriceList,
  scopeText,
  weekdayOf,
  weekdaysText,
  type MatchContext,
  type PriceListScope,
} from "@/modules/price-lists/shared";

// 2.6 bảng giá: quy tắc khớp, tự áp, chọn tay, công thức (KE-HOACH 5.3 "Quy tắc kênh bán, bảng giá")

const list = (id: string, over: Partial<PriceListScope> = {}): PriceListScope => ({
  id,
  name: id,
  dateFrom: null,
  dateTo: null,
  weekdays: [],
  timeFrom: null,
  timeTo: null,
  areaIds: [],
  channelIds: [],
  active: true,
  ...over,
});
// 18/12/2026 là thứ 6
const at = (over: Partial<MatchContext> = {}): MatchContext => ({
  day: "2026-12-18",
  minutes: 15 * 60,
  areaIds: ["t1"],
  channelId: "dinein",
  ...over,
});
const happy = list("happy", {
  dateFrom: "2026-12-01",
  dateTo: "2026-12-31",
  weekdays: [1, 2, 3, 4, 5],
  timeFrom: "14:00",
  timeTo: "17:00",
  areaIds: ["t1"],
  channelIds: ["dinein"],
});

describe("T2.9 bảng giá khớp theo thời gian, khu vực, kênh", () => {
  it("đúng khung giờ, tính từ phút đầu, không tính phút cuối", () => {
    expect(mismatchOf(happy, at({ minutes: 13 * 60 + 59 }))).toBe("time");
    expect(mismatchOf(happy, at({ minutes: 14 * 60 }))).toBeNull();
    expect(mismatchOf(happy, at({ minutes: 16 * 60 + 59 }))).toBeNull();
    expect(mismatchOf(happy, at({ minutes: 17 * 60 }))).toBe("time");
  });

  it("khung giờ qua nửa đêm", () => {
    const night = list("night", { timeFrom: "22:00", timeTo: "02:00" });
    expect(mismatchOf(night, at({ minutes: 23 * 60 }))).toBeNull();
    expect(mismatchOf(night, at({ minutes: 60 }))).toBeNull();
    expect(mismatchOf(night, at({ minutes: 120 }))).toBe("time");
    expect(mismatchOf(night, at({ minutes: 12 * 60 }))).toBe("time");
  });

  it("ngày hiệu lực gồm cả ngày đầu, ngày cuối; đúng thứ trong tuần", () => {
    expect(weekdayOf("2026-12-18")).toBe(5);
    expect(mismatchOf(happy, at({ day: "2026-11-30" }))).toBe("not_started");
    expect(mismatchOf(happy, at({ day: "2026-12-01" }))).toBeNull();
    expect(mismatchOf(happy, at({ day: "2026-12-31" }))).toBeNull();
    expect(mismatchOf(happy, at({ day: "2027-01-01" }))).toBe("expired");
    expect(mismatchOf(happy, at({ day: "2026-12-19" }))).toBe("weekday");
  });

  it("đúng khu vực, đúng kênh; đơn không ngồi bàn không khớp bảng giới hạn khu", () => {
    expect(mismatchOf(happy, at({ areaIds: ["vip"] }))).toBe("area");
    expect(mismatchOf(happy, at({ areaIds: ["vip", "t1"] }))).toBeNull();
    expect(mismatchOf(happy, at({ channelId: "takeaway" }))).toBe("channel");
    const t1 = list("t1", { areaIds: ["t1"] });
    expect(mismatchOf(t1, at({ channelId: "takeaway", areaIds: [] }))).toBe("area");
    expect(mismatchOf(list("off", { active: false }), at())).toBe("inactive");
  });
});

describe("T2.9 tự áp và chọn tay", () => {
  const vip = list("vip", { areaIds: ["vip"] });
  it("một bảng khớp thì tự áp; không bảng nào thì giá niêm yết", () => {
    expect(resolvePriceList([happy, vip], at())).toMatchObject({
      mode: "AUTO",
      current: { id: "happy" },
      needsChoice: false,
    });
    expect(resolvePriceList([happy, vip], at({ minutes: 600 }))).toMatchObject({
      current: null,
      needsChoice: false,
    });
  });

  it("hai bảng cùng khớp thì không tự áp, phải chọn", () => {
    const r = resolvePriceList([happy, vip], at({ areaIds: ["t1", "vip"] }));
    expect(r.current).toBeNull();
    expect(r.needsChoice).toBe(true);
    expect(r.matches.map((m) => m.id)).toEqual(["happy", "vip"]);
  });

  it("bảng thu ngân chọn giữ tới khi hết khớp, rồi về tự động", () => {
    const both = at({ areaIds: ["t1", "vip"] });
    const chosen = { mode: "CHOSEN", listId: "happy" } as const;
    expect(resolvePriceList([happy, vip], both, chosen)).toMatchObject({
      mode: "CHOSEN",
      current: { id: "happy" },
      needsChoice: false,
    });
    expect(resolvePriceList([happy, vip], { ...both, minutes: 17 * 60 }, chosen)).toMatchObject({
      mode: "AUTO",
      current: { id: "vip" },
    });
    // Chọn giữ giá niêm yết cũng chỉ giữ trong lúc còn hai bảng cùng khớp
    const listed = { mode: "CHOSEN", listId: null } as const;
    expect(resolvePriceList([happy, vip], both, listed)).toMatchObject({
      mode: "CHOSEN",
      current: null,
      needsChoice: false,
    });
    expect(resolvePriceList([happy, vip], at(), listed).current?.id).toBe("happy");
  });

  it("bảng người có quyền chọn giữ cho cả đơn, kể cả hết giờ; bảng ngừng dùng thì về tự động", () => {
    const fixed = { mode: "FIXED", listId: "happy" } as const;
    expect(resolvePriceList([happy, vip], at({ minutes: 1200 }), fixed).current?.id).toBe("happy");
    const off = [{ ...happy, active: false }, vip];
    expect(resolvePriceList(off, at({ areaIds: ["vip"] }), fixed)).toMatchObject({
      mode: "AUTO",
      current: { id: "vip" },
    });
    expect(resolvePriceList([happy], at(), { mode: "FIXED", listId: null })).toMatchObject({
      mode: "FIXED",
      current: null,
    });
  });

  it("chọn trong các bảng cùng khớp không cần duyệt, chọn khác thì cần", () => {
    const two = [{ id: "a" }, { id: "b" }];
    expect(classifyChoice(two, "a")).toEqual({ mode: "CHOSEN", needsApproval: false });
    expect(classifyChoice(two, null)).toEqual({ mode: "CHOSEN", needsApproval: false });
    expect(classifyChoice(two, "c")).toEqual({ mode: "FIXED", needsApproval: true });
    expect(classifyChoice([{ id: "a" }], "a")).toEqual({ mode: "AUTO", needsApproval: false });
    expect(classifyChoice([{ id: "a" }], null)).toEqual({ mode: "FIXED", needsApproval: true });
    expect(classifyChoice([], null)).toEqual({ mode: "AUTO", needsApproval: false });
    expect(classifyChoice([], "a")).toEqual({ mode: "FIXED", needsApproval: true });
  });
});

describe("mốc đổi giá và hai bảng có lúc cùng khớp", () => {
  it("tính số phút tới mốc gần nhất", () => {
    const daily = { ...happy, dateFrom: null, dateTo: null, weekdays: [] };
    expect(minutesToNextChange([daily], 13 * 60, 240)).toBe(60);
    expect(minutesToNextChange([daily], 15 * 60, 240)).toBe(120);
    expect(minutesToNextChange([daily], 17 * 60, 240)).toBe(21 * 60);
    expect(minutesToNextChange([happy], 23 * 60, 240)).toBe(5 * 60); // giờ cắt ngày 04:00
    expect(minutesToNextChange([list("x")], 600, 240)).toBeNull();
    expect(minutesToNextChange([{ ...daily, active: false }], 600, 240)).toBeNull();
  });

  it("báo trước hai bảng có lúc cùng khớp", () => {
    const over = (o: Partial<PriceListScope>) => mayOverlap(happy, list("b", o), "dinein");
    expect(over({})).toBe(true);
    expect(over({ timeFrom: "17:00", timeTo: "20:00" })).toBe(false);
    expect(over({ timeFrom: "16:30", timeTo: "20:00" })).toBe(true);
    expect(over({ timeFrom: "22:00", timeTo: "14:30" })).toBe(true);
    expect(over({ weekdays: [0, 6] })).toBe(false);
    expect(over({ dateFrom: "2027-01-01" })).toBe(false);
    expect(over({ areaIds: ["vip"] })).toBe(false);
    expect(over({ channelIds: ["grab"] })).toBe(false);
    expect(over({ active: false })).toBe(false);
    // Bảng giới hạn khu không bao giờ khớp đơn mang về, đơn app
    const area = list("area", { areaIds: ["t1"] });
    expect(mayOverlap(area, list("grab", { channelIds: ["grab"] }), "dinein")).toBe(false);
    expect(mayOverlap(area, list("all"), "dinein")).toBe(true);
  });
});

describe("công thức và chữ hiển thị", () => {
  it("tăng giảm theo % hoặc số tiền, làm tròn, không ra số âm", () => {
    const f = { op: "DOWN", type: "PERCENT", value: 1000, step: 1000 } as const;
    expect(applyFormula(260_000, f)).toBe(234_000);
    expect(applyFormula(185_000, f)).toBe(167_000);
    expect(applyFormula(25_000, f)).toBe(23_000);
    expect(applyFormula(33_333, { ...f, step: 0 })).toBe(30_000);
    expect(applyFormula(260_000, { ...f, op: "UP", value: 2500 })).toBe(325_000);
    expect(applyFormula(45_000, { op: "UP", type: "AMOUNT", value: 2_300, step: 500 })).toBe(
      47_500,
    );
    expect(applyFormula(5_000, { op: "DOWN", type: "AMOUNT", value: 9_000, step: 1000 })).toBe(0);
  });

  it("mô tả phạm vi", () => {
    expect(weekdaysText([1, 2, 3, 4, 5])).toBe("T2–T6");
    expect(weekdaysText([0, 6])).toBe("T7, CN");
    expect(weekdaysText([1, 3, 4, 5, 0])).toBe("T2, T4–T6, CN");
    expect(weekdaysText([0, 1, 2, 3, 4, 5, 6])).toBe("");
    const n = { area: () => "Tầng 1", channel: () => "Tại quán" };
    expect(scopeText(happy, n)).toBe(
      "01/12/2026 – 31/12/2026 · T2–T6 · 14:00–17:00 · Tại quán · Tầng 1",
    );
    expect(scopeText(list("x"), n)).toBe("Luôn hiệu lực · Mọi kênh");
  });
});
