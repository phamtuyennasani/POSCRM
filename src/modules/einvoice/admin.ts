import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { conflict, notFound, ruleViolation } from "@/lib/errors";
import { businessDay, businessDayRange } from "@/lib/business-day";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { getSettings, updateSettings } from "@/modules/settings/settings";
import { SETTINGS } from "@/modules/settings/registry";
import { buyerSchema } from "./buyer";
import { deadlineState, deadlineText, einvoiceDeadline, type DeadlineState } from "./deadline";
import { providerFor, queueCorrection, sendAllPending, sendNow, SETTLED } from "./service";

// Màn "Hóa đơn điện tử" (2.1.6, 2.1.7, 2.1.9, 2.1.10; KE-HOACH 5.5).

export const STATUS_LABEL: Record<string, string> = {
  PENDING: "Chờ gửi",
  SENDING: "Đang gửi",
  ISSUED: "Đã phát hành",
  FAILED: "Lỗi dữ liệu",
  CANCELLED: "Đã hủy",
  REPLACED: "Đã thay thế",
  ADJUSTED: "Đã điều chỉnh",
};

export const KIND_LABEL: Record<string, string> = {
  REPLACE: "Thay thế",
  ADJUST: "Điều chỉnh",
  CANCEL: "Hủy",
};

const WAITING = ["PENDING", "SENDING"] as const;
const CORRECTED = ["REPLACED", "ADJUSTED", "CANCELLED"] as const;
/** Số dòng nhiều nhất của danh sách, một chi nhánh hay gộp nhiều nơi. */
const LIST_LIMIT = 300;

export const listSchema = z.object({
  status: z.enum(["all", "waiting", "failed", "issued", "corrected"]).default("all"),
  q: z.string().trim().max(100).optional(),
});

async function deadlineOf(branchId: string) {
  const s = await getSettings(branchId);
  return (completedAt: Date | null, now: Date) => {
    if (!completedAt || s["einvoice.provider"] === "off") return null;
    const at = einvoiceDeadline(completedAt, s["einvoice.deadline"], s["day.timezone"]);
    return {
      at: at.toISOString(),
      state: deadlineState(at, now, s["einvoice.warnHours"]) as DeadlineState,
      text: deadlineText(at, now),
    };
  };
}

/** Số hóa đơn chưa phát hành sắp quá hạn, đã quá hạn, lỗi dữ liệu (dùng cho cảnh báo chung). */
export async function einvoiceCounts(branchId: string, now = new Date()) {
  const s = await getSettings(branchId);
  const open = await prisma.eInvoice.findMany({
    where: { branchId, status: { in: [...WAITING, "FAILED"] } },
    select: { status: true, order: { select: { completedAt: true } } },
  });
  const dl = await deadlineOf(branchId);
  let soon = 0;
  let overdue = 0;
  for (const e of open) {
    const d = dl(e.order.completedAt, now);
    if (d?.state === "soon") soon += 1;
    if (d?.state === "overdue") overdue += 1;
  }
  const outage = await prisma.connectionOutage.findFirst({
    where: { branchId, service: "einvoice", endedAt: null },
    orderBy: { startedAt: "desc" },
  });
  return {
    enabled: s["einvoice.provider"] !== "off",
    waiting: open.filter((e) => e.status !== "FAILED").length,
    failed: open.filter((e) => e.status === "FAILED").length,
    soon,
    overdue,
    outageSince: outage?.startedAt ?? null,
  };
}

export async function listEInvoices(branchId: string, raw: unknown, now = new Date()) {
  const f = listSchema.parse(raw);
  const s = await getSettings(branchId);
  const where: Prisma.EInvoiceWhereInput = { branchId };
  if (f.status === "waiting") where.status = { in: [...WAITING] };
  if (f.status === "failed") where.status = "FAILED";
  if (f.status === "issued") where.status = "ISSUED";
  if (f.status === "corrected") where.status = { in: [...CORRECTED] };
  if (f.q)
    where.OR = [
      { order: { code: { contains: f.q } } },
      { buyerCompany: { contains: f.q } },
      { buyerTaxCode: { contains: f.q } },
      { number: { contains: f.q } },
    ];
  const rows = await prisma.eInvoice.findMany({
    where,
    include: {
      order: { select: { code: true, total: true, completedAt: true } },
      corrections: { orderBy: { createdAt: "desc" }, take: 1 },
    },
    orderBy: [{ order: { completedAt: "desc" } }, { id: "desc" }],
    take: LIST_LIMIT,
  });
  const dl = await deadlineOf(branchId);
  const counts = await einvoiceCounts(branchId, now);
  const dayStart = businessDayRange(
    businessDay(now, s["day.cutoff"], s["day.timezone"]),
    s["day.cutoff"],
    s["day.timezone"],
  ).start;
  const issuedToday = await prisma.eInvoice.count({
    where: { branchId, issuedAt: { gte: dayStart } },
  });
  const outages = await prisma.connectionOutage.findMany({
    where: { branchId, service: "einvoice" },
    orderBy: { startedAt: "desc" },
    take: 20,
  });
  const provider = await providerFor(branchId);
  return {
    enabled: counts.enabled,
    providerName: provider?.name ?? null,
    stats: {
      issuedToday,
      waiting: counts.waiting,
      failed: counts.failed,
      soon: counts.soon,
      overdue: counts.overdue,
    },
    outage: outages.find((o) => !o.endedAt) ?? null,
    outages,
    rows: rows.map((e) => {
      const c = e.corrections[0];
      return {
        id: e.id,
        orderId: e.orderId,
        orderCode: e.order.code,
        completedAt: e.order.completedAt?.toISOString() ?? null,
        buyer: e.buyerCompany
          ? `${e.buyerCompany}${e.buyerTaxCode ? ` · MST ${e.buyerTaxCode}` : ""}`
          : "Khách lẻ",
        total: e.order.total,
        status: e.status,
        statusLabel: STATUS_LABEL[e.status] ?? e.status,
        errorKind: e.errorKind,
        error: e.error,
        symbol: e.symbol,
        number: e.number,
        deadline: (SETTLED as readonly string[]).includes(e.status)
          ? null
          : dl(e.order.completedAt, now),
        correction: c
          ? {
              kind: c.kind,
              kindLabel: KIND_LABEL[c.kind],
              status: c.status,
              symbol: c.symbol,
              number: c.number,
            }
          : null,
      };
    }),
  };
}

/**
 * Danh sách của một hoặc nhiều chi nhánh (trang Quản lý xem gộp, quyết định 146). Mỗi nơi đọc bằng đúng hàm của
 * một chi nhánh (hạn gửi, nhà cung cấp, mất kết nối đều là của riêng nơi đó) rồi cộng số đếm và gộp dòng;
 * mỗi dòng ghi chi nhánh của nó.
 */
export async function listEInvoicesIn(branchIds: string[], raw: unknown, now = new Date()) {
  const parts = await Promise.all(
    branchIds.map(async (branchId) => ({ branchId, ...(await listEInvoices(branchId, raw, now)) })),
  );
  const sum = (pick: (s: (typeof parts)[number]["stats"]) => number) =>
    parts.reduce((total, p) => total + pick(p.stats), 0);
  return {
    // Bật phát hành, nhà cung cấp và lần mất kết nối đang diễn ra là của từng chi nhánh
    branches: parts.map(({ branchId, enabled, providerName, outage }) => ({
      branchId,
      enabled,
      providerName,
      outage,
    })),
    stats: {
      issuedToday: sum((s) => s.issuedToday),
      waiting: sum((s) => s.waiting),
      failed: sum((s) => s.failed),
      soon: sum((s) => s.soon),
      overdue: sum((s) => s.overdue),
    },
    outages: parts
      .flatMap((p) => p.outages)
      .sort((x, y) => y.startedAt.getTime() - x.startedAt.getTime())
      .slice(0, 20),
    rows: parts
      .flatMap((p) => p.rows.map((row) => ({ ...row, branchId: p.branchId })))
      .sort(
        (x, y) =>
          (y.completedAt ?? "").localeCompare(x.completedAt ?? "") || y.id.localeCompare(x.id),
      )
      .slice(0, LIST_LIMIT),
  };
}

export async function getEInvoice(branchId: string, id: string) {
  const e = await prisma.eInvoice.findFirst({
    where: { id, branchId },
    include: {
      order: { select: { id: true, code: true, total: true, completedAt: true } },
      corrections: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!e) throw notFound("Không tìm thấy hóa đơn điện tử");
  const job = await prisma.outboxJob.findUnique({ where: { dedupeKey: `einvoice:${e.id}` } });
  const users = await prisma.user.findMany({
    where: { id: { in: e.corrections.flatMap((c) => [c.createdBy, c.approvedBy ?? ""]) } },
    select: { id: true, displayName: true },
  });
  const name = (id: string | null) => users.find((u) => u.id === id)?.displayName ?? null;
  const dl = await deadlineOf(branchId);
  return {
    id: e.id,
    status: e.status,
    statusLabel: STATUS_LABEL[e.status] ?? e.status,
    order: {
      id: e.order.id,
      code: e.order.code,
      total: e.order.total,
      completedAt: e.order.completedAt?.toISOString() ?? null,
    },
    buyer: {
      company: e.buyerCompany ?? "",
      taxCode: e.buyerTaxCode ?? "",
      address: e.buyerAddress ?? "",
      email: e.buyerEmail ?? "",
      buyerName: e.buyerName ?? "",
    },
    provider: e.provider,
    symbol: e.symbol,
    number: e.number,
    lookupCode: e.lookupCode,
    lookupUrl: e.lookupUrl,
    taxAuthorityCode: e.taxAuthorityCode,
    issuedAt: e.issuedAt?.toISOString() ?? null,
    attempts: e.attempts,
    lastAttemptAt: e.lastAttemptAt?.toISOString() ?? null,
    nextAttemptAt:
      job && (job.status === "RETRYING" || job.status === "PENDING")
        ? job.runAt.toISOString()
        : null,
    error: e.error,
    errorKind: e.errorKind,
    deadline: (SETTLED as readonly string[]).includes(e.status)
      ? null
      : dl(e.order.completedAt, new Date()),
    payload: e.payload,
    corrections: e.corrections.map((c) => ({
      id: c.id,
      kind: c.kind,
      kindLabel: KIND_LABEL[c.kind],
      status: c.status,
      statusLabel: c.status === "ISSUED" ? "Đã gửi" : (STATUS_LABEL[c.status] ?? c.status),
      reason: c.reason,
      symbol: c.symbol,
      number: c.number,
      lookupCode: c.lookupCode,
      error: c.error,
      errorKind: c.errorKind,
      by: name(c.createdBy),
      approvedBy: name(c.approvedBy),
      at: c.createdAt.toISOString(),
    })),
  };
}

export const reissueSchema = z.object({
  ids: z.array(z.string().length(26)).min(1, "Chưa chọn hóa đơn").max(300),
  buyer: buyerSchema.nullable().optional(),
});

/** Phát hành lại hóa đơn chờ gửi hoặc lỗi (2.1.7); sửa người mua khi chỉ chọn một hóa đơn. */
export async function reissue(actor: AuditActor, raw: unknown) {
  const input = reissueSchema.parse(raw);
  if (input.buyer !== undefined && input.ids.length !== 1)
    throw ruleViolation("Chỉ sửa thông tin người mua khi phát hành lại từng hóa đơn");
  if (!(await providerFor(actor.branchId)))
    throw ruleViolation("Chưa bật phát hành hóa đơn điện tử (tab Cài đặt)");
  const list = await prisma.eInvoice.findMany({
    where: { branchId: actor.branchId, id: { in: input.ids } },
    include: { order: { select: { code: true } } },
  });
  const ready = list.filter((e) => !(SETTLED as readonly string[]).includes(e.status));
  if (!ready.length) throw ruleViolation("Các hóa đơn đã chọn đã phát hành");
  for (const e of ready) {
    const b = input.buyer;
    const buyerData =
      b === undefined
        ? {}
        : {
            buyerCompany: b?.company ?? null,
            buyerTaxCode: b?.taxCode ?? null,
            buyerAddress: b?.address || null,
            buyerEmail: b?.email || null,
            buyerName: b?.buyerName || null,
          };
    await prisma.eInvoice.update({
      where: { id: e.id },
      data: { ...buyerData, status: "PENDING", error: null, errorKind: null },
    });
    await writeAudit(prisma, actor, {
      action: "einvoice.reissue",
      entityType: "einvoice",
      entityId: e.id,
      entityLabel: `Hóa đơn ${e.order.code}`,
      before:
        b === undefined
          ? { loi: e.error }
          : {
              nguoi_mua: e.buyerCompany ? `${e.buyerCompany} · MST ${e.buyerTaxCode}` : "Khách lẻ",
            },
      after:
        b === undefined
          ? undefined
          : { nguoi_mua: b ? `${b.company} · MST ${b.taxCode}` : "Khách lẻ" },
    });
    await sendNow(actor.branchId, e.id, `Hóa đơn ${e.order.code}`);
  }
  return { count: ready.length };
}

export const correctionSchema = z.object({
  kind: z.enum(["REPLACE", "ADJUST", "CANCEL"]),
  reason: z.string().trim().min(3, "Ghi lý do (ít nhất 3 ký tự)").max(255),
  buyer: buyerSchema.nullable().optional(),
});

/** Thay thế, điều chỉnh thông tin, hủy hóa đơn đã phát hành (2.1.10). Cần quyền hoàn tiền. */
export async function createCorrection(
  actor: AuditActor,
  approvedBy: { id: string; name: string } | null,
  einvoiceId: string,
  raw: unknown,
) {
  const input = correctionSchema.parse(raw);
  const e = await prisma.eInvoice.findFirst({
    where: { id: einvoiceId, branchId: actor.branchId },
    include: { order: { select: { code: true } }, corrections: true },
  });
  if (!e) throw notFound("Không tìm thấy hóa đơn điện tử");
  if (!(await providerFor(actor.branchId)))
    throw ruleViolation("Chưa bật phát hành hóa đơn điện tử (tab Cài đặt)");
  const allowed: Record<string, string[]> = {
    REPLACE: ["ISSUED", "ADJUSTED"],
    ADJUST: ["ISSUED", "ADJUSTED"],
    CANCEL: ["ISSUED"],
  };
  if (!allowed[input.kind].includes(e.status))
    throw ruleViolation(
      e.status === "CANCELLED" || e.status === "REPLACED"
        ? `Hóa đơn này ${STATUS_LABEL[e.status].toLowerCase()}, không sửa được nữa`
        : "Hóa đơn chưa phát hành, sửa thông tin rồi phát hành lại",
    );
  if (e.corrections.some((c) => c.status === "PENDING" || c.status === "SENDING"))
    throw conflict("Hóa đơn này đang có một yêu cầu sửa chờ gửi");
  if (input.kind !== "CANCEL" && input.buyer === undefined)
    throw ruleViolation("Nhập thông tin người mua đúng cho hóa đơn mới");
  const c = await prisma.eInvoiceCorrection.create({
    data: {
      branchId: actor.branchId,
      einvoiceId: e.id,
      kind: input.kind,
      reason: input.reason,
      buyer:
        input.kind === "CANCEL" || !input.buyer
          ? undefined
          : ({
              company: input.buyer.company,
              taxCode: input.buyer.taxCode,
              ...(input.buyer.address ? { address: input.buyer.address } : {}),
              ...(input.buyer.email ? { email: input.buyer.email } : {}),
              ...(input.buyer.buyerName ? { name: input.buyer.buyerName } : {}),
            } as Prisma.InputJsonValue),
      createdBy: actor.userId!,
      approvedBy: approvedBy?.id ?? null,
    },
  });
  await writeAudit(prisma, actor, {
    action: "einvoice.correct",
    entityType: "einvoice",
    entityId: e.id,
    entityLabel: `Hóa đơn ${e.order.code}`,
    before: { so: e.number ? `${e.symbol} · ${e.number}` : null },
    after: {
      thao_tac: KIND_LABEL[input.kind],
      nguoi_mua: input.buyer ? `${input.buyer.company} · MST ${input.buyer.taxCode}` : undefined,
    },
    reason: input.reason,
    approvedBy,
    sensitive: true,
  });
  await queueCorrection(actor.branchId, c.id, `${KIND_LABEL[input.kind]} hóa đơn ${e.order.code}`);
  return { id: c.id };
}

export const settingsSchema = z.object({
  provider: SETTINGS["einvoice.provider"].schema,
  mockMode: SETTINGS["einvoice.mockMode"].schema,
  deadline: SETTINGS["einvoice.deadline"].schema,
  warnHours: SETTINGS["einvoice.warnHours"].schema,
  lookupPortal: SETTINGS["einvoice.lookupPortal"].schema,
});

export async function einvoiceSettings(branchId: string) {
  const s = await getSettings(branchId);
  return {
    provider: s["einvoice.provider"],
    mockMode: s["einvoice.mockMode"],
    deadline: s["einvoice.deadline"],
    warnHours: s["einvoice.warnHours"],
    lookupPortal: s["einvoice.lookupPortal"],
    sellerReady: !!(s["store.taxCode"] && s["store.name"] && s["store.address"]),
  };
}

/** Lưu cài đặt; bật nhà cung cấp thì gửi ngay mọi hóa đơn đang chờ. */
export async function saveEInvoiceSettings(actor: AuditActor, raw: unknown) {
  const input = settingsSchema.parse(raw);
  const before = (await getSettings(actor.branchId))["einvoice.provider"];
  await updateSettings(actor, {
    "einvoice.provider": input.provider,
    "einvoice.mockMode": input.mockMode,
    "einvoice.deadline": input.deadline,
    "einvoice.warnHours": input.warnHours,
    "einvoice.lookupPortal": input.lookupPortal,
  });
  const sent =
    input.provider !== "off" && before !== input.provider
      ? await sendAllPending(actor.branchId)
      : 0;
  return { ...(await einvoiceSettings(actor.branchId)), sent };
}
