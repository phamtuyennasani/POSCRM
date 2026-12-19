import "server-only";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { prisma, transaction, type Tx } from "@/lib/db";
import { badRequest, ruleViolation, forbidden } from "@/lib/errors";
import { hashToken } from "@/modules/auth/session";
import { menuForChannel } from "@/modules/guest/catalog";
import { secret } from "@/modules/guest/requests";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { runIdempotent } from "@/modules/system/idempotency";
import {
  openInTx,
  openOrderSchema,
  newItemSchema,
  insertItems,
  recalcOrder,
  sendDraftsInTx,
  notify,
} from "@/modules/orders/orders";
import { queueKitchenPrint } from "@/modules/orders/kitchen";
import { checkOrderStock } from "@/modules/inventory/sales";
import { currentDay } from "@/modules/inventory/ledger";
import { transferQr } from "@/modules/payments/payments";
import { publish } from "@/modules/realtime/bus";
import { localParts } from "@/lib/business-day";
import { getSettings } from "@/modules/settings/settings";
const hour = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const shopSchema = z.object({
  enabled: z.boolean(),
  pause: z.boolean(),
  start: hour,
  end: hour,
  intro: z.string().trim().max(500),
});
const setting = (branchId: string) => ({ branchId, name: "storefront" });
const changed = (branchId: string) =>
  publish({ branchId, type: "tables.changed", data: { orderId: null } });
async function policy(tx: Tx, branchId: string) {
  const row = await tx.extensionSetting.findUnique({ where: { branchId_name: setting(branchId) } });
  return row
    ? shopSchema.parse(row.value)
    : { enabled: false, pause: false, start: "07:00", end: "21:00", intro: "" };
}
export async function shopDesk(branchId: string) {
  const b = await prisma.branch.findUniqueOrThrow({ where: { id: branchId } });
  return { code: b.code, config: await policy(prisma, branchId) };
}
export async function saveShop(a: AuditActor, d: z.infer<typeof shopSchema>, key: string | null) {
  return runIdempotent(key, a, "shop.configure", d, async (tx) => {
    const id = setting(a.branchId);
    await tx.extensionSetting.upsert({
      where: { branchId_name: id },
      create: { ...id, value: d },
      update: { value: d },
    });
    await writeAudit(tx, a, {
      action: "shop.configure",
      entityType: "branch",
      entityId: a.branchId,
      after: d,
    });
    return { enabled: d.enabled };
  });
}
const id = z.string().length(26);
const auth = {
  phone: z
    .string()
    .trim()
    .regex(/^0\d{9}$/),
  token: secret,
};
const line = z.object({
  productId: id,
  variantId: id.optional(),
  options: z.array(id).max(30).default([]),
  quantity: z.int().min(1).max(50),
  price: z.int().nonnegative(),
});
export const orderInput = z.object({
  ...auth,
  code: z.string().min(1).max(10),
  pickupAt: z.iso.datetime(),
  name: z.string().trim().min(1).max(80),
  delivery: z.boolean(),
  address: z.string().trim().max(250).default(""),
  prepaid: z.boolean(),
  lines: z.array(line).min(1).max(40),
});
export const shopper = z.discriminatedUnion("op", [
  z.object({ op: z.literal("menu"), code: z.string().min(1).max(10) }),
  orderInput.extend({ op: z.literal("send") }),
  z.object({ op: z.literal("status"), ...auth }),
  z.object({ op: z.literal("verify"), ...auth, pin: z.string().regex(/^\d{6}$/) }),
]);
const itemData = line.extend({ name: z.string() });
const payload = orderInput
  .omit({ token: true, phone: true, code: true, pickupAt: true, lines: true })
  .extend({ lines: z.array(itemData), pin: z.string() });
async function windowFor(tx: Tx, code: string) {
  const b = await tx.branch.findFirst({
    where: { code, active: true },
    select: { name: true, id: true, address: true, phone: true },
  });
  if (!b) throw forbidden();
  const config = await policy(tx, b.id);
  if (!config.enabled) throw ruleViolation("Quán chưa mở trang đặt món");
  const { hour, minute } = localParts(new Date(), (await getSettings(b.id))["day.timezone"]);
  const now = String(hour).padStart(2, "0") + ":" + String(minute).padStart(2, "0");
  const { start, end } = config;
  const open =
    !config.pause &&
    (start === end || (start < end ? now >= start && now < end : now >= start || now < end));
  return { b, open, config };
}
async function catalog(tx: Tx, branchId: string) {
  const g = await tx.guestPolicy.findUnique({ where: { branchId } });
  const m = await menuForChannel(tx, {
    branchId,
    hidden: g?.hidden ?? [],
    autoSend: false,
    radius: 0,
  });
  return m.items.filter((p) => !p.weight);
}
export async function storefront(code: string) {
  const { b, open, config } = await windowFor(prisma, code);
  return {
    name: b.name,
    address: b.address,
    phone: b.phone,
    open,
    start: config.start,
    end: config.end,
    intro: config.intro,
    items: await catalog(prisma, b.id),
  };
}
async function quote(tx: Tx, branchId: string, lines: z.infer<typeof line>[]) {
  const menu = await catalog(tx, branchId);
  return lines.map((l) => {
    const p = menu.find((p) => p.id === l.productId);
    if (!p) throw badRequest("Có món không còn bán, vui lòng chọn lại");
    const v = p.variants.find((v) => v.id === l.variantId);
    if (!v && (l.variantId || p.variants.length)) throw badRequest("Chọn lại cỡ món");
    const opts = p.groups.flatMap((g) => {
      const m = g.options.filter((o) => l.options.includes(o.id));
      if (m.length < g.min || (g.max && m.length > g.max)) throw badRequest("Chọn lại " + g.name);
      return m;
    });
    if (
      opts.length !== l.options.length ||
      l.price !== (v?.price ?? p.price) + opts.reduce((n, m) => n + m.price, 0)
    )
      throw badRequest("Giá hoặc lựa chọn đã thay đổi, kiểm tra lại giỏ hàng");
    return {
      ...l,
      name: [p.name, v?.name, ...opts.map((o) => o.name)].filter(Boolean).join(" · "),
    };
  });
}
const activeTime = () => new Date(Date.now() - 5 * 60000);
export async function place(d: z.infer<typeof orderInput>) {
  const tokenHash = hashToken(d.token),
    pickupAt = new Date(d.pickupAt);
  const b = await transaction(async (tx) => {
    const { b, open } = await windowFor(tx, d.code);
    if (!open) throw ruleViolation("Quán đang tạm ngưng nhận đơn");
    if (
      (d.delivery && !d.address) ||
      +pickupAt < Date.now() - 60000 ||
      +pickupAt > Date.now() + 7 * 86400000
    )
      throw badRequest("Kiểm tra địa chỉ và giờ nhận trong vòng 7 ngày");
    const exists = await tx.onlineOrder.findUnique({ where: { tokenHash } });
    if (exists) {
      if (exists.branchId !== b.id || exists.phone !== d.phone) throw forbidden();
      return b.id;
    }
    if (
      (await tx.onlineOrder.count({
        where: {
          branchId: b.id,
          phone: d.phone,
          requestedAt: { gte: new Date(Date.now() - 3600000) },
        },
      })) >= 3
    )
      throw ruleViolation("Tối đa ba yêu cầu một giờ");
    const lines = await quote(tx, b.id, d.lines);
    await tx.onlineOrder.create({
      data: {
        branchId: b.id,
        tokenHash,
        phone: d.phone,
        status: "VERIFY",
        pickupAt,
        payload: {
          lines,
          delivery: d.delivery,
          address: d.delivery ? d.address : "",
          name: d.name,
          prepaid: d.prepaid,
          pin: String(randomInt(100000, 1000000)),
        },
      },
    });
    return b.id;
  });
  changed(b);
  return { sent: true };
}
export async function verifyOrder(d: { token: string; phone: string; pin: string }) {
  const r = await prisma.onlineOrder.findFirst({
    where: {
      tokenHash: hashToken(d.token),
      phone: d.phone,
      status: "VERIFY",
      requestedAt: { gte: activeTime() },
    },
  });
  if (!r) throw badRequest("Mã hết hạn hoặc không khớp");
  const data = payload.parse(r.payload);
  if (data.pin !== d.pin) throw badRequest("Mã hết hạn hoặc không khớp");
  const claimed = await prisma.onlineOrder.updateMany({
    where: { id: r.id, status: "VERIFY" },
    data: { status: "PENDING", payload: { ...data, pin: "" } },
  });
  if (!claimed.count) throw ruleViolation("Mã đã được dùng");
  changed(r.branchId);
  return { verified: true };
}
export async function track(d: { token: string; phone: string }) {
  const r = await prisma.onlineOrder.findFirst({
    where: {
      tokenHash: hashToken(d.token),
      phone: d.phone,
      requestedAt: { gte: new Date(Date.now() - 14 * 86400000) },
    },
  });
  if (!r) throw forbidden("Không tìm thấy đơn");
  const p = payload.parse(r.payload);
  const o = r.orderId
    ? await prisma.order.findFirst({ where: { id: r.orderId, branchId: r.branchId } })
    : null;
  const status =
    r.status === "VERIFY" && r.requestedAt < activeTime()
      ? "EXPIRED"
      : o?.status === "CANCELLED"
        ? "CANCELLED"
        : r.status;
  const qr =
    o?.status === "OPEN" && p.prepaid && o.total > o.paidTotal
      ? await transferQr(r.branchId, o.total - o.paidTotal, o.code)
      : null;
  return {
    status,
    reason: r.reason,
    paid: o?.status === "COMPLETED",
    prepaid: p.prepaid,
    number: o?.code,
    total: o?.total ?? p.lines.reduce((a, l) => a + l.price * l.quantity, 0),
    qr: qr ? { data: qr.data, content: qr.content, amount: qr.amount } : null,
  };
}
export async function incoming(branchId: string) {
  const rows = await prisma.onlineOrder.findMany({
    where: {
      branchId,
      OR: [
        { status: "VERIFY", requestedAt: { gte: activeTime() } },
        { status: { in: ["PENDING", "ACCEPTED", "READY", "ON_ROUTE"] } },
      ],
    },
    orderBy: { requestedAt: "asc" },
    take: 100,
  });
  return rows.map((r) => ({
    id: r.id,
    phone: r.phone,
    status: r.status,
    orderId: r.orderId,
    pickup: r.pickupAt.toISOString(),
    ...payload.parse(r.payload),
  }));
}
export const decision = z.object({
  id,
  op: z.enum(["ACCEPTED", "REJECTED", "READY", "ON_ROUTE", "DONE"]),
  reason: z.string().trim().max(200).optional(),
});
export async function resolveOnline(
  a: AuditActor,
  d: z.infer<typeof decision>,
  key: string | null,
) {
  const { branchId } = a;
  const result = await runIdempotent(key, a, "online.resolve", d, async (tx) => {
    const r = await tx.onlineOrder.findFirst({ where: { branchId, id: d.id } });
    if (!r) throw forbidden();
    const p = payload.parse(r.payload);
    const choices: Record<string, string[]> = {
      PENDING: ["ACCEPTED", "REJECTED"],
      ACCEPTED: ["READY"],
      READY: p.delivery ? ["ON_ROUTE"] : ["DONE"],
      ON_ROUTE: ["DONE"],
    };
    if (!choices[r.status]?.includes(d.op)) throw ruleViolation("Đơn đã được xử lý");
    if (d.op === "REJECTED" && !d.reason) throw badRequest("Nhập lý do từ chối");
    const lock = await tx.onlineOrder.updateMany({
      where: { id: d.id, status: r.status },
      data: { status: d.op, reason: d.op === "REJECTED" ? d.reason : null },
    });
    if (!lock.count) throw ruleViolation("Đơn vừa được xử lý");
    let orderId = r.orderId,
      version = 0,
      tickets: string[] = [];
    if (d.op === "ACCEPTED") {
      const lines = await quote(tx, branchId, p.lines);
      const day = await currentDay(branchId);
      const skipDefaultItemIds = (
        await tx.defaultOrderItem.findMany({ where: { branchId, active: true } })
      ).map((i) => i.id);
      const o = await openInTx(
        tx,
        a,
        {
          ...openOrderSchema.parse({
            type: "TAKEAWAY",
            note:
              "Online · " +
              (p.delivery ? "Giao hàng" : "Đến lấy") +
              " · " +
              p.name +
              " · " +
              r.phone +
              " " +
              p.address,
          }),
          skipDefaultItemIds,
        },
        day,
      );
      orderId = o.id;
      version = o.version;
      const ids = await insertItems(
        tx,
        a,
        o.id,
        day,
        lines.map((l) =>
          newItemSchema.parse({
            productId: l.productId,
            quantity: l.quantity,
            variantId: l.variantId,
            modifiers: l.options.map((modifierId) => ({ modifierId })),
            takeaway: true,
          }),
        ),
        { qr: true },
      );
      await recalcOrder(tx, o.id);
      await checkOrderStock(tx, branchId, o.id);
      tickets = (await sendDraftsInTx(tx, a, o, ids)).ticketIds;
      await tx.onlineOrder.update({ where: { id: d.id }, data: { orderId } });
    }
    if (
      d.op === "DONE" &&
      !(await tx.order.count({ where: { id: r.orderId ?? "", branchId, status: "COMPLETED" } }))
    )
      throw ruleViolation("Thu tiền và hoàn tất đơn bán trước khi giao xong");
    await writeAudit(tx, a, {
      action: "online." + d.op,
      entityType: "online_order",
      entityId: d.id,
      reason: d.reason,
      after: { orderId },
    });
    return { orderId, tickets, version };
  });
  if (result.orderId && result.version) notify(branchId, result.orderId, result.version, true);
  else changed(branchId);
  if (result.tickets.length) await queueKitchenPrint(branchId, result.tickets);
  return result;
}
