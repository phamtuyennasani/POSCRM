import { z } from "zod";
import { mulRatio } from "@/lib/money";
import { priceOrder, type PriceInput } from "@/modules/orders/pricing";
import { inTimeWindow, weekdayOf } from "@/modules/price-lists/shared";

const ref = z.string().length(26);
const count = z.number().int().min(0).max(2e9);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const forms = {
  ORDER: "Giảm giá đơn",
  VALUE: "Theo giá trị đơn",
  BUY: "Mua món tặng món",
  FIXED: "Đồng giá",
};
export const ruleSchema = z
  .object({
    kind: z.enum(["ORDER", "VALUE", "BUY", "FIXED"]),
    mode: z.enum(["PERCENT", "AMOUNT"]).default("PERCENT"),
    value: count.default(0),
    threshold: count.default(0),
    buy: count.min(1).max(999).default(1),
    give: count.min(1).max(999).default(1),
    products: z.array(ref).max(300).default([]),
    categories: z.array(ref).max(100).default([]),
    gifts: z.array(ref).max(100).default([]),
    groupId: ref.nullable().default(null),
    tierId: ref.nullable().default(null),
    from: z.iso.date().nullable().default(null),
    to: z.iso.date().nullable().default(null),
    start: time.nullable().default(null),
    end: time.nullable().default(null),
    weekdays: z.array(count.max(6)).max(7).default([]),
    birthday: z.boolean().default(false),
    channel: z.enum(["DINE_IN", "TAKEAWAY", "DELIVERY"]).nullable().default(null),
  })
  .superRefine((r, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: "custom", message });
    if (r.from && r.to && r.to < r.from) fail("Ngày kết thúc trước ngày bắt đầu");
    if (!!r.start !== !!r.end || (r.start && r.start === r.end))
      fail("Kiểm tra giờ bắt đầu và kết thúc");
    if (r.kind !== "FIXED" && (!r.value || (r.mode === "PERCENT" && r.value > 100)))
      fail("Mức giảm không hợp lệ");
    if (r.kind === "VALUE" && !r.threshold) fail("Nhập giá trị đơn tối thiểu");
    if ((r.kind === "BUY" || r.kind === "FIXED") && !r.products.length && !r.categories.length)
      fail("Chọn món hoặc nhóm món");
    if (r.kind === "BUY" && !r.gifts.length) fail("Chọn món tặng hoặc giảm giá");
  });
export type Rule = z.infer<typeof ruleSchema>;
export const promoSchema = z.object({
  name: z.string().trim().min(1).max(150),
  budget: count.default(0),
  perCustomer: count.default(0),
  stack: z.boolean().default(false),
  coded: z.boolean().default(false),
  rule: ruleSchema,
});
export const choiceSchema = z.object({
  selected: z.array(ref).max(50).nullable().default(null),
  code: z.string().trim().toUpperCase().max(64).default(""),
  gift: ref.nullable().default(null),
});
export type Choice = z.infer<typeof choiceSchema>;
export type Campaign = z.infer<typeof promoSchema> & {
  id: string;
  spent: number;
  used: number;
  codeId?: string;
};
export type Match = {
  id: string;
  name: string;
  amount: number;
  codeId: string | null;
  giftIds: string[];
  giftMissing: number;
  applied: boolean;
  reason: string;
};
export type Benefits = {
  applied: Match[];
  matches: Match[];
  tier: number;
  tierName: string;
  total: number;
  choice: Choice;
};
export interface Context {
  day: string;
  minutes: number;
  channel: string;
  customer: {
    birthday: string | null;
    groupIds: string[];
    tier: { id: string; name: string; discountBp: number } | null;
  } | null;
  items: { id: string; productId: string | null; categoryId: string | null }[];
}
export function timing(r: Rule, day: string, minutes: number) {
  if (r.from && r.from > day) return "Sắp chạy";
  if (r.to && r.to < day) return "Đã kết thúc";
  if (
    (r.weekdays.length && !r.weekdays.includes(weekdayOf(day))) ||
    !inTimeWindow(minutes, r.start, r.end)
  )
    return "Ngoài giờ";
  return "Đang chạy";
}
function unavailable(p: Campaign, ctx: Context) {
  const r = p.rule,
    c = ctx.customer;
  const status = timing(r, ctx.day, ctx.minutes);
  if (status !== "Đang chạy") return status;
  if (r.channel && r.channel !== ctx.channel) return "Sai kênh bán";
  if (r.birthday && c?.birthday?.slice(5) !== ctx.day.slice(5)) return "Chưa đúng sinh nhật khách";
  if (r.groupId && !c?.groupIds.includes(r.groupId)) return "Sai nhóm khách";
  if (r.tierId && c?.tier?.id !== r.tierId) return "Sai hạng thành viên";
  if (p.perCustomer && !c) return "Cần gắn khách hàng";
  if (p.perCustomer && p.used >= p.perCustomer) return "Khách đã dùng hết lượt";
  if (p.budget && p.spent >= p.budget) return "Đã hết ngân sách";
  return "";
}

// Giảm món trước khi chia thuế. Chỉ sửa bản sao đầu vào để lần tính tiếp không giảm hai lần.
export function calculate(input: PriceInput, ctx: Context, promos: Campaign[], choice: Choice) {
  const base = priceOrder(input);
  const items = base.lines
    .map((l, i) => ({
      ...l,
      ...ctx.items[i],
      qty: Math.max(0, input.lines[i].quantity - (input.lines[i].returnedQty ?? 0)),
    }))
    .filter((l) => l.amount > 0 && l.qty);
  const customer = ctx.customer;
  const tier = customer?.tier;
  const matches: Match[] = [],
    cuts = new Map<string, number>();
  let orderOff = 0,
    exclusive = false;
  const percent = (n: number, r: Rule) =>
    Math.min(n, r.mode === "PERCENT" ? mulRatio(n, r.value, 100) : r.value);
  const price = (discounts: Map<string, number>, off: number) => {
    const adjusted: PriceInput = {
      ...input,
      lines: input.lines.map((l, i) =>
        discounts.has(l.id)
          ? { ...l, discountRate: null, discount: base.lines[i].discount + discounts.get(l.id)! }
          : l,
      ),
    };
    const p = priceOrder(adjusted);
    const memberOff = tier ? mulRatio(p.itemsTotal - p.orderDiscount, tier.discountBp, 10000) : 0;
    return {
      tier: memberOff,
      price: priceOrder({
        ...adjusted,
        orderDiscount: { type: "AMOUNT", value: p.orderDiscount + memberOff + off },
      }),
    };
  };
  const sorted = [...promos].sort((a, b) => Number(!!b.codeId) - Number(!!a.codeId));
  for (const p of sorted) {
    if (p.coded && !p.codeId) continue;
    const r = p.rule;
    const m: Match = {
      id: p.id,
      name: p.name,
      amount: 0,
      codeId: p.codeId ?? null,
      giftIds: r.kind === "BUY" || r.kind === "VALUE" ? r.gifts : [],
      giftMissing: 0,
      applied: false,
      reason: unavailable(p, ctx),
    };
    if (m.reason) {
      if (p.codeId) matches.push(m);
      continue;
    }
    const selected = !!p.codeId || !choice.selected || choice.selected.includes(p.id);
    const eligible = items.filter(
      (l) =>
        (!r.products.length && !r.categories.length) ||
        r.products.includes(l.productId ?? "") ||
        r.categories.includes(l.categoryId ?? ""),
    );
    const enough = eligible.reduce((s, l) => s + l.qty, 0) >= 1000 * r.buy;
    if (!eligible.length || base.itemsTotal < r.threshold || (r.kind === "BUY" && !enough)) {
      if (p.codeId) matches.push({ ...m, reason: "Đơn chưa đủ điều kiện về món hoặc giá trị" });
      continue;
    }
    const next = new Map(cuts);
    const due = (l: (typeof items)[number]) => l.amount - (next.get(l.id) ?? 0);
    let add = 0;
    if (r.kind === "FIXED") {
      for (const l of eligible)
        next.set(l.id, Math.max(next.get(l.id) ?? 0, l.amount - mulRatio(r.value, l.qty, 1000)));
    } else if ((r.kind === "BUY" || r.kind === "VALUE") && r.gifts.length) {
      const gift = choice.gift && r.gifts.includes(choice.gift) ? choice.gift : null;
      let remain = 1000 * r.give;
      let trigger = r.kind === "BUY" ? r.buy * 1000 : 0;
      // Nếu món mua và món tặng trùng nhau, giữ đủ số lượng mua trước.
      const reserved = new Map<string, number>();
      const target = (v: string | null) => (gift ? gift === v : r.gifts.includes(v ?? ""));
      for (const l of [...eligible].sort(
        (a, b) => Number(target(a.productId)) - Number(target(b.productId)),
      )) {
        const take = Math.min(trigger, l.qty);
        reserved.set(l.id, take);
        trigger -= take;
      }
      for (const l of items.filter((l) => target(l.productId))) {
        const q = Math.min(remain, l.qty - (reserved.get(l.id) ?? 0));
        if (q > 0) {
          next.set(l.id, (next.get(l.id) ?? 0) + percent(mulRatio(due(l), q, l.qty), r));
          remain -= q;
        }
      }
      m.giftMissing = remain;
      if (remain) m.reason = "Thêm đủ món tặng vào đơn";
    } else {
      const current = price(cuts, orderOff).price;
      add = percent(current.itemsTotal - current.orderDiscount, r);
    }
    const before = price(cuts, orderOff).price,
      after = price(next, orderOff + add).price;
    m.amount = Math.max(
      0,
      before.itemsTotal - before.orderDiscount - (after.itemsTotal - after.orderDiscount),
    );
    if (!m.reason && !m.amount) m.reason = "Không còn tiền được giảm";
    if (p.budget && p.spent + m.amount > p.budget) m.reason = "Không đủ ngân sách";
    if (!m.reason && matches.some((x) => x.applied) && (exclusive || !p.stack))
      m.reason = "Không được gộp chương trình";
    if (!m.reason && selected) {
      m.applied = true;
      exclusive = !p.stack;
      orderOff += add;
      next.forEach((v, k) => cuts.set(k, v));
    }
    matches.push(m);
  }
  const result = price(cuts, orderOff);
  const applied = matches.filter((m) => m.applied);
  const benefits: Benefits = {
    applied,
    matches,
    tier: result.tier,
    tierName: tier?.name ?? "",
    choice,
    total:
      base.itemsTotal - base.orderDiscount - (result.price.itemsTotal - result.price.orderDiscount),
  };
  return { ...result, benefits, base };
}
