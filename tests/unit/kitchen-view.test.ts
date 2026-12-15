import { describe, expect, it } from "vitest";
import { flowStatus, readyOf } from "@/modules/kitchen/progress";
import { clockText, waitLevel, type KitchenItem } from "@/modules/kitchen/shared";
import {
  itemGroups,
  passes,
  priorityRows,
  readyGroups,
  tableCards,
  type KitchenFilter,
} from "@/modules/kitchen/view";

// Cách xem màn bếp (2.3.2) và tiến độ từng suất (2.3.3).

const T0 = Date.parse("2026-12-15T11:00:00.000Z");
const at = (min: number) => new Date(T0 + min * 60_000).toISOString();

let n = 0;
function item(p: Partial<KitchenItem>): KitchenItem {
  n += 1;
  const quantity = p.quantity ?? 1;
  const readyQty = p.readyQty ?? 0;
  return {
    id: `i${n}`,
    orderId: "o1",
    orderCode: "DH-000001",
    orderType: "DINE_IN",
    orderClosed: false,
    where: "Bàn 1",
    guests: 2,
    staff: "Mai",
    stationId: "hot",
    categoryId: "lau",
    productId: `p${n}`,
    name: "Lẩu thái",
    unit: "nồi",
    quantity,
    readyQty,
    servedQty: 0,
    byWeight: false,
    pendingWeight: false,
    status: "SENT",
    note: null,
    modifiers: [],
    priority: false,
    takeaway: false,
    parent: null,
    ticketId: "t1",
    batch: 1,
    sentAt: at(0),
    startedAt: null,
    readyAt: null,
    remindedAt: null,
    pending: quantity - readyQty,
    toServe: readyQty,
    ...p,
  };
}

const ALL: KitchenFilter = { zones: [], zone: "all", group: "all", table: "all", q: "" };

describe("tiến độ từng suất", () => {
  it("số phần đã xong tính cả phần đã mang ra; dòng cũ đã xong là xong hết", () => {
    expect(readyOf({ status: "PREPARING", quantity: 3000, readyQty: 1000, servedQty: 2000 })).toBe(
      2000,
    );
    expect(readyOf({ status: "READY", quantity: 3000, readyQty: 0, servedQty: 0 })).toBe(3000);
    expect(readyOf({ status: "SENT", quantity: 2000, readyQty: 0, servedQty: 0 })).toBe(0);
  });
  it("trạng thái theo số đã xong và đã mang ra", () => {
    expect(flowStatus("SENT", 2000, 0, 0)).toBe("SENT");
    expect(flowStatus("SENT", 2000, 1000, 0)).toBe("PREPARING");
    expect(flowStatus("PREPARING", 2000, 2000, 0)).toBe("READY");
    expect(flowStatus("READY", 2000, 2000, 2000)).toBe("SERVED");
    expect(flowStatus("READY", 2000, 1000, 0)).toBe("PREPARING");
  });
});

describe("đồng hồ chờ", () => {
  it("đổi màu theo hai ngưỡng", () => {
    expect(waitLevel(9 * 60 + 59, 10, 20)).toBe("ok");
    expect(waitLevel(10 * 60, 10, 20)).toBe("slow");
    expect(waitLevel(20 * 60, 10, 20)).toBe("late");
  });
  it("hiện phút:giây, quá một giờ thì có giờ", () => {
    expect(clockText(65)).toBe("01:05");
    expect(clockText(3725)).toBe("1:02:05");
  });
});

describe("lọc", () => {
  it("theo khu của màn, khu đang chọn, nhóm món, bàn và tìm không dấu", () => {
    const a = item({ name: "Gỏi cuốn tôm", stationId: "cold", categoryId: "khai", where: "Bàn 3" });
    expect(passes(a, ALL)).toBe(true);
    expect(passes(a, { ...ALL, zones: ["hot"] })).toBe(false);
    expect(passes(a, { ...ALL, zones: ["hot", "cold"], zone: "hot" })).toBe(false);
    expect(passes(a, { ...ALL, group: "lau" })).toBe(false);
    expect(passes(a, { ...ALL, table: "Bàn 3" })).toBe(true);
    expect(passes(a, { ...ALL, q: "goi cuon" })).toBe(true);
    expect(passes(a, { ...ALL, q: "ban 3" })).toBe(true);
    expect(passes(a, { ...ALL, q: "lẩu" })).toBe(false);
  });
});

describe("ba cách xem", () => {
  it("theo bàn: gom các lần gửi, bàn chờ lâu nhất lên đầu, bàn đã xong hết thì ẩn", () => {
    const now = T0 + 30 * 60_000;
    const cards = tableCards(
      [
        item({ where: "Bàn 1", sentAt: at(20), batch: 2, ticketId: "t2" }),
        item({ where: "Bàn 1", sentAt: at(5), batch: 1 }),
        item({ where: "Bàn 2", sentAt: at(0), quantity: 1, readyQty: 1, status: "READY" }),
        item({ where: "Bàn 3", orderId: "o3", sentAt: at(10) }),
      ],
      now,
    );
    expect(cards.map((c) => c.where)).toEqual(["Bàn 1", "Bàn 3"]);
    expect(cards[0].sections.map((s) => s.batch)).toEqual([1, 2]);
    expect(Math.round(cards[0].oldest / 60)).toBe(25);
  });

  it("ưu tiên: món được nhắc lên đầu, rồi món gọi ưu tiên, rồi chờ lâu nhất", () => {
    const old = item({ name: "Cũ", sentAt: at(0) });
    const vip = item({ name: "Ưu tiên", sentAt: at(9), priority: true });
    const reminded = item({ name: "Nhắc", sentAt: at(10), remindedAt: at(15) });
    const done = item({ name: "Xong", quantity: 1, readyQty: 1 });
    expect(priorityRows([old, vip, reminded, done], true).map((i) => i.name)).toEqual([
      "Nhắc",
      "Ưu tiên",
      "Cũ",
    ]);
    expect(priorityRows([old, vip, reminded], false).map((i) => i.name)).toEqual([
      "Ưu tiên",
      "Cũ",
      "Nhắc",
    ]);
  });

  it("gộp theo món: cộng số phần còn làm, món theo cân đếm mỗi dòng một phần", () => {
    const groups = itemGroups([
      item({ name: "Gỏi", unit: "phần", quantity: 2, where: "Bàn 1", sentAt: at(3) }),
      item({ name: "Gỏi", unit: "phần", quantity: 3, readyQty: 1, where: "Bàn 2", sentAt: at(1) }),
      item({ name: "Cá", unit: "kg", quantity: 1.2, byWeight: true }),
      item({ name: "Cá", unit: "kg", quantity: 0.8, byWeight: true }),
    ]);
    expect(groups.map((g) => [g.name, g.total])).toEqual([
      ["Gỏi", 4],
      ["Cá", 2],
    ]);
    expect(groups[0].sources.map((s) => s.where)).toEqual(["Bàn 2", "Bàn 1"]);
  });

  it("chờ mang ra: gom theo bàn, xong sớm nhất lên đầu", () => {
    const groups = readyGroups([
      item({ where: "Bàn 1", quantity: 1, readyQty: 1, readyAt: at(8) }),
      item({ where: "Bàn 2", quantity: 2, readyQty: 1, readyAt: at(3) }),
      item({ where: "Bàn 2", quantity: 1, readyQty: 1, readyAt: at(6) }),
      item({ where: "Bàn 3", quantity: 1, readyQty: 1, toServe: 0 }),
    ]);
    expect(groups.map((g) => [g.where, g.items.length])).toEqual([
      ["Bàn 2", 2],
      ["Bàn 1", 1],
    ]);
    expect(groups[0].readyAt).toBe(at(6));
  });
});
