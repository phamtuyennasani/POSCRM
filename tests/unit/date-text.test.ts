import { describe, expect, it } from "vitest";
import {
  dateToDay,
  dayTimeText,
  dayToDate,
  inRange,
  readDay,
  readDayTime,
  readTime,
  todayWithin,
} from "@/lib/date-text";

const day = (text: string) => readDay(text, 2026)?.value ?? null;
const time = (text: string) => readTime(text)?.value ?? null;

describe("gõ ngày", () => {
  it("hiểu các cách gõ thường gặp", () => {
    for (const text of ["23/12/2026", "23122026", "2026-12-23", "23-12-2026", " 23.12.2026 "])
      expect(day(text), text).toBe("2026-12-23");
    expect(day("1/2/2026")).toBe("2026-02-01");
  });

  it("gõ thiếu năm thì lấy năm nay và chờ rời ô", () => {
    expect(readDay("23/12", 2026)).toEqual({ value: "2026-12-23", live: false });
    expect(readDay("23/12/2027", 2026)).toEqual({ value: "2027-12-23", live: true });
  });

  it("không nhận ngày không có thật", () => {
    for (const text of [
      "31/02/2026",
      "31/04/2026",
      "32/01/2026",
      "0/1/2026",
      "1/13/2026",
      "2026-02-30",
    ])
      expect(day(text), text).toBeNull();
    for (const text of ["", "abc", "23/12/26", "23/12/202", "2312"])
      expect(day(text), text).toBeNull();
  });

  it("đúng năm nhuận", () => {
    expect(day("29/02/2024")).toBe("2024-02-29");
    expect(day("29/02/2000")).toBe("2000-02-29");
    expect(day("29/02/2026")).toBeNull();
    expect(day("29/02/1900")).toBeNull();
  });

  it("chỉ nhận năm từ 1900 đến 2100", () => {
    expect(day("01/01/1900")).toBe("1900-01-01");
    expect(day("31/12/2100")).toBe("2100-12-31");
    expect(day("31/12/1899")).toBeNull();
    expect(day("01/01/2101")).toBeNull();
  });
});

describe("gõ giờ", () => {
  it("hiểu có hoặc không có dấu hai chấm", () => {
    for (const text of ["08:30", "8:30", "0830", "830", "8h30", "8.30"])
      expect(time(text), text).toBe("08:30");
    expect(time("8")).toBe("08:00");
    expect(time("22h")).toBe("22:00");
    expect(time("0000")).toBe("00:00");
    expect(time("23:59")).toBe("23:59");
  });

  it("gõ dở thì chờ rời ô, không nhận vội", () => {
    expect(readTime("12")?.live).toBe(false);
    expect(readTime("123")?.live).toBe(false);
    expect(readTime("1230")?.live).toBe(true);
  });

  it("không nhận giờ sai", () => {
    for (const text of ["24:00", "8:60", "8:3", "25", "abc", ""])
      expect(time(text), text).toBeNull();
  });
});

describe("gõ ngày kèm giờ", () => {
  const read = (text: string, now?: string) => readDayTime(text, 2026, now);

  it("hiểu kiểu Việt Nam và kiểu máy", () => {
    for (const text of [
      "23/12/2026 19:30",
      "23122026 1930",
      "2026-12-23T19:30",
      "2026-12-23T19:30:45",
    ])
      expect(read(text), text).toEqual({ value: "2026-12-23T19:30", live: true });
  });

  it("chỉ gõ ngày thì giữ giờ đang có, chưa có giờ thì báo còn thiếu", () => {
    expect(read("24/12/2026", "19:30")).toEqual({ value: "2026-12-24T19:30", live: false });
    expect(read("24/12/2026")).toEqual({ day: "2026-12-24" });
  });

  it("sai một phần là không nhận", () => {
    expect(read("31/02/2026 19:30")).toBeNull();
    expect(read("23/12/2026 25:00", "19:30")).toBeNull();
  });

  it("hiện lại đúng giá trị, bỏ phần giây", () => {
    expect(dayTimeText("2026-12-23")).toBe("23/12/2026");
    expect(dayTimeText("2026-12-23T19:30")).toBe("23/12/2026 19:30");
    expect(dayTimeText("2026-12-23T19:30:45")).toBe("23/12/2026 19:30");
  });
});

describe("không lệch ngày", () => {
  it("đổi sang lịch rồi đổi về vẫn đúng ngày ở mọi múi giờ", () => {
    const zone = process.env.TZ;
    try {
      for (const tz of ["Asia/Ho_Chi_Minh", "UTC", "America/Los_Angeles", "Pacific/Kiritimati"]) {
        process.env.TZ = tz;
        const at = dayToDate("2024-01-01");
        for (let i = 0; i < 800; i++, at.setDate(at.getDate() + 1)) {
          const key = dateToDay(at);
          expect(dateToDay(dayToDate(key)), tz).toBe(key);
        }
        expect(dateToDay(at), tz).toBe("2026-03-11");
      }
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });
});

describe("khoảng được chọn", () => {
  it("tính cả ngày đầu và ngày cuối, kể cả khi giá trị có giờ", () => {
    expect(inRange("2026-12-23", "2026-12-23", "2026-12-23")).toBe(true);
    expect(inRange("2026-12-22", "2026-12-23")).toBe(false);
    expect(inRange("2026-12-24", undefined, "2026-12-23")).toBe(false);
    expect(inRange("2026-12-23T22:00", undefined, "2026-12-23")).toBe(true);
  });

  it("sau 0 giờ mà quán chưa cắt ngày thì Hôm nay là ngày đang bán", () => {
    expect(todayWithin("2026-12-23")).toBe("2026-12-23");
    expect(todayWithin("2026-12-24", undefined, "2026-12-23")).toBe("2026-12-23");
    expect(todayWithin("2027-01-01", undefined, "2026-12-31")).toBe("2026-12-31");
    expect(todayWithin("2026-12-24", undefined, "2026-12-20")).toBeNull();
    expect(todayWithin("2026-12-24", "2026-12-25")).toBeNull();
  });
});
