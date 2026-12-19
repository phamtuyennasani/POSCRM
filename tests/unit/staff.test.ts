import { payPeriod, paidWork } from "@/components/staff/pay-labels";
import { it, expect } from "vitest";
import { attendance, earnings, contract, hhmm, itemCommission } from "@/modules/staff/pay";
const shift = { start: 1320, end: 1800, breakMin: 30 },
  day = "2026-12-19";
const work = { day, shift, sheet: { status: "WORK", arrived: 1330, departed: 1860, fine: 2000 } };
it("T5.1 ca qua ngày, nghỉ giữa giờ, muộn và tăng ca", () => {
  expect(hhmm(1860)).toBe("07:00");
  expect(attendance(work)).toMatchObject({ regular: 440, overtime: 60, late: 10, early: 0 });
  expect(attendance({ ...work, sheet: { ...work.sheet, departed: 1780 } })).toMatchObject({
    regular: 420,
    overtime: 0,
    early: 20,
  });
  expect(attendance({ ...work, sheet: null }).paid).toBe(false);
});
it("T5.2 lương ca, giờ, ngày, cố định, phụ cấp và ứng lương", () => {
  const rows = [
    work,
    { ...work, sheet: { ...work.sheet, status: "PAID", fine: 0 } },
    { ...work, day: "2026-12-20", sheet: { ...work.sheet, status: "UNPAID", fine: 0 } },
  ];
  for (const [basis, base] of [
    ["FIXED", 60000],
    ["DAY", 60000],
    ["SHIFT", 120000],
    ["HOUR", 890000],
  ] as const) {
    const s = earnings(
      contract.parse({ basis, rate: 60000, extra: 10000, deduction: 3000, bonusBp: 100 }),
      rows,
      300000,
      5000,
      8000,
    );
    expect(s).toMatchObject({ base, days: 1, shifts: 2, regular: 890, overtime: 60, bonus: 3000 });
    expect(paidWork(s)).toBe(
      { FIXED: "1 kỳ", DAY: "1 ngày", SHIFT: "2 ca", HOUR: "14 giờ 50 phút" }[basis],
    );
    expect(s.net).toBe(base + s.overtimePay + 5000);
    if (basis === "HOUR") expect(s.overtimePay).toBe(90000);
  }
});
it("T5.3 ưu tiên món, lùi về nhóm, hoàn số lẻ không cộng hai lần", () => {
  const t = [
    { kind: "CATEGORY", id: "c", amount: 1000 },
    { kind: "PRODUCT", id: "p", amount: 1500 },
  ] as const;
  expect(itemCommission([...t], "p", "c", 2000) + itemCommission([...t], "p", "c", -500)).toBe(
    2250,
  );
  expect(itemCommission([...t], "q", "c", 1200)).toBe(1200);
});

it("5.2.6 hiển thị kỳ lương và tổng giờ công qua nhiều ngày", () => {
  expect(payPeriod({ start: day, end: day })).toBe("19/12/2026");
  expect(payPeriod({ start: day, end: "2027-01-02" })).toBe("19/12/2026 – 02/01/2027");
  expect(paidWork({ basis: "HOUR", days: 25, regular: 12000, shifts: 25 })).toBe("200 giờ");
});
