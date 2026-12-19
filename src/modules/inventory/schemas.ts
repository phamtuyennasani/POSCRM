import { z } from "zod";
const id = z.string().regex(/^[0-9A-Z]{26}$/);
const name = z.string().trim().min(1).max(100);
const code = name.max(32).toUpperCase();
const note = name.max(255);
const money = z.number().int().min(0).max(2_000_000_000);
const qty = z.number().int().positive().max(9_999_999_999);
const day = z.iso.date();
const line = z.object({ ingredientId: id, qtyMilli: qty });
const recipe = z.object({
  target: z.enum(["PRODUCT", "VARIANT", "MODIFIER", "SEMI"]),
  targetId: id,
  lines: z.array(line).max(100),
});
const doc = { replaceId: id.optional(), day: day.optional(), draft: z.boolean().default(false) };
const ingredientSchema = z.object({
  op: z.literal("ingredient"),
  id: id.optional(),
  code,
  name,
  groupName: name,
  kind: z.enum(["RAW", "TOOL", "SEMI"]),
  unit: name.max(32),
  minMilli: z.number().int().min(0).max(9_999_999_999).default(0),
  maxMilli: z.number().int().min(0).max(9_999_999_999).default(0),
  costMode: z.enum(["AVERAGE", "FIXED"]),
  unitCost: money,
  conversions: z
    .array(z.object({ unit: name.max(32), factorMilli: qty }))
    .max(30)
    .default([]),
});
export const commandSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("policy"), enabled: z.boolean(), allowNegative: z.boolean() }),
  ingredientSchema,
  z.object({
    op: z.literal("import"),
    rows: z
      .array(ingredientSchema.omit({ id: true }))
      .min(1)
      .max(300),
  }),
  z.object({ op: z.literal("recipes"), recipes: z.array(recipe).min(1).max(300) }),
  z.object({
    op: z.literal("supplier"),
    id: id.optional(),
    code,
    name,
    phone: z.string().trim().max(32).default(""),
    address: z.string().trim().max(255).default(""),
    openingDebt: money.default(0),
  }),
  z.object({
    op: z.literal("purchase"),
    ...doc,
    supplierId: id,
    items: z
      .array(z.object({ ingredientId: id, unit: name.max(32), quantity: qty, price: money }))
      .min(1)
      .max(200),
    costs: z
      .array(z.object({ label: name, amount: money.positive() }))
      .max(30)
      .default([]),
    discount: money.default(0),
    paid: money.default(0),
    accountId: id.optional(),
  }),
  z.object({ op: z.literal("finish"), kind: z.enum(["purchase", "count"]), id }),
  z.object({ op: z.literal("return"), itemId: id, qtyMilli: qty }),
  z.object({ op: z.literal("pay"), supplierId: id, accountId: id, amount: money.positive() }),
  z.object({
    op: z.literal("count"),
    ...doc,
    lines: z
      .array(
        z.object({
          ingredientId: id,
          expected: z.number().int().optional(),
          actual: z.number().nonnegative().int().max(9_999_999_999),
        }),
      )
      .min(1)
      .max(300),
  }),
  z.object({
    op: z.literal("issue"),
    day: day.optional(),
    kind: z.enum(["WASTE", "INTERNAL"]),
    reason: note,
    ...line.shape,
  }),
  z.object({ op: z.literal("produce"), ...line.shape }),
  z.object({
    op: z.literal("account"),
    kind: z.enum(["CASH", "BANK", "WALLET"]),
    name,
    opening: money.default(0),
    auto: z.boolean().default(true),
  }),
  z.object({
    op: z.literal("cash"),
    accountId: id,
    kind: z.enum(["IN", "OUT", "SALARY"]),
    amount: money.positive(),
    category: name,
    note: note.optional(),
    includeInProfit: z.boolean(),
  }),
  z.object({ op: z.literal("defaultAccount"), accountId: id }),
  z.object({ op: z.literal("transfer"), fromId: id, toId: id, amount: money.positive() }),
  z.object({ op: z.literal("lock"), through: day }),
]);
export type Command = z.infer<typeof commandSchema>;
export type Op<K extends Command["op"]> = Extract<Command, { op: K }>;
export const labels: Record<string, string> = {
  PURCHASE: "Nhập hàng",
  RETURN: "Trả hàng nhập",
  COUNT: "Kiểm kho",
  WASTE: "Xuất hủy",
  INTERNAL: "Dùng nội bộ",
  PRODUCE: "Sản xuất",
  CONSUME: "Nguyên liệu sản xuất",
  SALE: "Bán hàng",
  REFUND: "Hoàn tiền",
  CANCEL: "Hủy món đã làm",
  CHECK: "Kiểm đồ",
  OPEN: "Đầu kỳ",
  TRANSFER: "Chuyển quỹ",
  PAY: "Trả nhà cung cấp",
  SALARY: "Lương",
  APP: "Đối soát app",
  SHIFT: "Thu chi ca",
  DEPOSIT: "Cọc đặt bàn",
  VOID: "Hủy giao dịch",
  CASH: "Tiền mặt",
  BANK: "Ngân hàng",
  WALLET: "Ví",
  IN: "Thu",
  OUT: "Chi",
  RAW: "Nguyên liệu",
  TOOL: "Dụng cụ",
  SEMI: "Bán thành phẩm",
  PRODUCT: "Món",
  VARIANT: "Cỡ món",
  MODIFIER: "Topping",
};
