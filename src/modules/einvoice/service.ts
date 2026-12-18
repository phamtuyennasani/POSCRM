import "server-only";
import type { EInvoice, EInvoiceCorrection, Prisma } from "@/generated/prisma/client";
import { prisma, type Tx } from "@/lib/db";
import {
  enqueue,
  kickWorker,
  registerJobHandler,
  retryJob,
  PermanentJobError,
} from "@/modules/queue/queue";
import { publish } from "@/modules/realtime/bus";
import { getSettings } from "@/modules/settings/settings";
import { getOrder } from "@/modules/orders/queries";
import { mapToEInvoice } from "./mapping";
import { MockEInvoiceProvider } from "./mock-provider";
import {
  EInvoiceDataError,
  isDataError,
  type EInvoiceBuyer,
  type EInvoiceInput,
  type EInvoiceIssued,
  type EInvoiceLine,
  type EInvoiceProvider,
} from "./provider";

// Phát hành hóa đơn điện tử qua hàng đợi (2.1.3, 2.1.4, 2.1.9, 2.1.10; KE-HOACH 5.5).
// Lỗi mạng: hóa đơn giữ "chờ gửi", tự thử lại, ghi nhật ký mất kết nối; có mạng lại thì gửi ngay
// mọi hóa đơn đang chờ. Lỗi dữ liệu: dừng, chờ người sửa rồi phát hành lại.

export const ISSUE_JOB = "einvoice.issue";
export const CORRECT_JOB = "einvoice.correct";
/** Khoảng chờ giữa các lần thử tối đa 10 phút: 1.100 lần là khoảng 7 ngày. */
const MAX_ATTEMPTS = 1100;
const SERVICE = "einvoice";
/** Hóa đơn đã xong việc gửi, không gửi lại */
export const SETTLED = ["ISSUED", "CANCELLED", "REPLACED", "ADJUSTED"] as const;

const g = globalThis as unknown as {
  __poscrmEInvoice?: EInvoiceProvider | null;
  __poscrmMockEInvoice?: MockEInvoiceProvider;
};

/** Kiểm thử thay nhà cung cấp; null là trở lại theo cài đặt. */
export function setEInvoiceProvider(p: EInvoiceProvider | null) {
  g.__poscrmEInvoice = p;
}

/** Nhà cung cấp theo cài đặt của quán; null khi chưa bật phát hành. */
export async function providerFor(branchId: string): Promise<EInvoiceProvider | null> {
  const s = await getSettings(branchId);
  if (s["einvoice.provider"] === "off") return null;
  if (g.__poscrmEInvoice) return g.__poscrmEInvoice;
  g.__poscrmMockEInvoice ??= new MockEInvoiceProvider();
  g.__poscrmMockEInvoice.mode = s["einvoice.mockMode"];
  return g.__poscrmMockEInvoice;
}

function changed(branchId: string, id: string) {
  publish({ type: "einvoice.changed", branchId, data: { id } });
}

// ── Dữ liệu gửi đi ──

const METHOD: Record<string, string> = {
  CASH: "Tiền mặt",
  BANK: "Chuyển khoản",
  CARD: "Thẻ",
  APP: "App đối soát",
};

export function buyerOf(inv: {
  buyerCompany: string | null;
  buyerTaxCode: string | null;
  buyerAddress: string | null;
  buyerEmail: string | null;
  buyerName: string | null;
}): EInvoiceBuyer | null {
  const b: EInvoiceBuyer = {};
  if (inv.buyerCompany) b.company = inv.buyerCompany;
  if (inv.buyerTaxCode) b.taxCode = inv.buyerTaxCode;
  if (inv.buyerAddress) b.address = inv.buyerAddress;
  if (inv.buyerEmail) b.email = inv.buyerEmail;
  if (inv.buyerName) b.name = inv.buyerName;
  return Object.keys(b).length ? b : null;
}

async function seller(branchId: string) {
  const s = await getSettings(branchId);
  return { name: s["store.name"], taxCode: s["store.taxCode"], address: s["store.address"] };
}

/** Dữ liệu hóa đơn của một đơn đã thu đủ, lấy từ hàm tính tiền (2.1.2). */
export async function buildEInvoiceInput(
  inv: EInvoice,
  override?: { invoiceId?: string; buyer?: EInvoiceBuyer | null },
): Promise<EInvoiceInput> {
  const view = await getOrder(inv.branchId, inv.orderId);
  if (view.status !== "COMPLETED" || !view.completedAt)
    throw new EInvoiceDataError(`Đơn ${view.code} chưa thu đủ tiền`);
  if (
    view.totals.total !== view.totals.paidTotal ||
    view.payments.reduce((sum, p) => sum + p.amount, 0) !== view.totals.total
  )
    throw new EInvoiceDataError(`Tiền đã thu không khớp tổng đã chốt của đơn ${view.code}`);
  const counted = view.items.filter(
    (i) => i.status !== "CANCELLED" && i.status !== "PENDING_CONFIRM",
  );
  const kinds = [...new Set(view.payments.map((p) => METHOD[p.kind] ?? p.label))];
  return mapToEInvoice({
    invoiceId: override?.invoiceId ?? inv.id,
    orderCode: view.code,
    issuedAt: new Date(view.completedAt),
    tax: view.totals.tax,
    seller: await seller(inv.branchId),
    buyer: override && "buyer" in override ? (override.buyer ?? null) : buyerOf(inv),
    items: counted.flatMap((i) => [
      {
        name: i.name,
        unit: i.unit,
        quantity: Math.round((i.quantity - i.returnedQty) * 1000) / 1000,
        unitPrice: i.unitPrice + i.modifierTotal,
        discount: i.discount,
        amount: i.amount,
        taxRateBp: i.taxRateBp,
        details: [
          ...i.modifiers.map((m) => (m.quantity > 1 ? `${m.name} x${m.quantity}` : m.name)),
          ...i.children.filter((c) => c.amount === 0).map((c) => c.name),
        ],
      },
      // Món trong combo có tiền riêng (nâng cấp) thì thành dòng riêng
      ...i.children
        .filter((c) => c.amount !== 0)
        .map((c) => ({
          name: c.name,
          unit: c.unit,
          quantity: Math.round((c.quantity - c.returnedQty) * 1000) / 1000,
          unitPrice: c.unitPrice + c.modifierTotal,
          discount: c.discount,
          amount: c.amount,
          taxRateBp: c.taxRateBp,
        })),
    ]),
    discountShares: view.totals.discountShares,
    surcharges: view.totals.surcharges,
    taxBuckets: view.totals.taxBuckets,
    rounding: view.totals.rounding,
    total: view.totals.total,
    paymentMethod: kinds.join("/") || "Tiền mặt",
  });
}

// ── Hàng đợi ──

const dedupeKey = (einvoiceId: string) => `einvoice:${einvoiceId}`;

export async function queueEInvoice(branchId: string, einvoiceId: string, label: string, tx?: Tx) {
  return enqueue(
    {
      branchId,
      type: ISSUE_JOB,
      payload: { einvoiceId },
      label,
      dedupeKey: dedupeKey(einvoiceId),
      maxAttempts: MAX_ATTEMPTS,
    },
    tx,
  );
}

/** Gửi ngay một hóa đơn đang chờ hoặc lỗi: chạy lại việc cũ, chưa có việc thì tạo. */
export async function sendNow(branchId: string, einvoiceId: string, label: string) {
  const job = await prisma.outboxJob.findUnique({ where: { dedupeKey: dedupeKey(einvoiceId) } });
  if (!job) return queueEInvoice(branchId, einvoiceId, label);
  if (job.status === "FAILED" || job.status === "DONE") return retryJob(job.id);
  if (job.status !== "RUNNING") {
    await prisma.outboxJob.update({ where: { id: job.id }, data: { runAt: new Date() } });
    kickWorker();
  }
  return job;
}

/** Bật phát hành: gửi mọi hóa đơn đang chờ của quán (KE-HOACH 5.5). */
export async function sendAllPending(branchId: string) {
  const list = await prisma.eInvoice.findMany({
    where: { branchId, status: { in: ["PENDING", "SENDING"] } },
    include: { order: { select: { code: true } } },
  });
  for (const inv of list) await sendNow(branchId, inv.id, `Hóa đơn ${inv.order.code}`);
  // Yêu cầu điều chỉnh, hủy (hoàn tiền) của hóa đơn đã phát hành đang chờ bật lại
  const waiting = await prisma.eInvoiceCorrection.findMany({
    where: { branchId, status: "PENDING" },
    select: { einvoiceId: true },
    distinct: ["einvoiceId"],
  });
  for (const c of waiting) await kickCorrections(branchId, c.einvoiceId);
  return list.length;
}

// ── Nhật ký mất kết nối (2.1.9) ──

async function recordOutage(branchId: string, error: string) {
  const open = await prisma.connectionOutage.findFirst({
    where: { branchId, service: SERVICE, endedAt: null },
    orderBy: { startedAt: "desc" },
  });
  if (open) {
    await prisma.connectionOutage.update({
      where: { id: open.id },
      data: { failures: { increment: 1 }, lastError: error.slice(0, 500) },
    });
  } else {
    await prisma.connectionOutage.create({
      data: { branchId, service: SERVICE, startedAt: new Date(), lastError: error.slice(0, 500) },
    });
  }
}

/** Nhà cung cấp đã trả lời: đóng đợt mất kết nối, gửi ngay các hóa đơn đang chờ thử lại. */
async function connectionOk(branchId: string) {
  const closed = await prisma.connectionOutage.updateMany({
    where: { branchId, service: SERVICE, endedAt: null },
    data: { endedAt: new Date() },
  });
  if (closed.count === 0) return;
  const kicked = await prisma.outboxJob.updateMany({
    where: { branchId, type: { in: [ISSUE_JOB, CORRECT_JOB] }, status: "RETRYING" },
    data: { runAt: new Date() },
  });
  if (kicked.count) kickWorker();
}

/** Gọi nhà cung cấp: phân loại lỗi dữ liệu và lỗi mạng, cập nhật nhật ký mất kết nối. */
async function callProvider<T>(branchId: string, fn: () => Promise<T>): Promise<T> {
  try {
    const r = await fn();
    await connectionOk(branchId);
    return r;
  } catch (e) {
    if (isDataError(e)) {
      await connectionOk(branchId);
      throw e;
    }
    await recordOutage(branchId, e instanceof Error ? e.message : String(e));
    throw e;
  }
}

function errorFields(e: unknown) {
  const message = (e instanceof Error ? e.message : String(e)).slice(0, 500);
  return isDataError(e)
    ? { status: "FAILED" as const, error: message, errorKind: "data" }
    : { status: "PENDING" as const, error: message, errorKind: "network" };
}

function issuedFields(r: EInvoiceIssued) {
  return {
    providerInvoiceId: r.providerInvoiceId,
    symbol: r.symbol,
    number: r.number,
    lookupCode: r.lookupCode,
    taxAuthorityCode: r.taxAuthorityCode,
    lookupUrl: r.lookupUrl,
    issuedAt: new Date(),
    error: null,
    errorKind: null,
  };
}

registerJobHandler(ISSUE_JOB, async (job) => {
  const { einvoiceId } = job.payload as { einvoiceId: string };
  const inv = await prisma.eInvoice.findUnique({ where: { id: einvoiceId } });
  if (!inv) throw new PermanentJobError("Không tìm thấy hóa đơn điện tử");
  if ((SETTLED as readonly string[]).includes(inv.status)) return { already: inv.status };
  const provider = await providerFor(inv.branchId);
  if (!provider)
    throw new PermanentJobError("Chưa bật phát hành hóa đơn điện tử (Hóa đơn điện tử → Cài đặt)");
  await prisma.eInvoice.update({
    where: { id: inv.id },
    data: {
      status: "SENDING",
      attempts: { increment: 1 },
      lastAttemptAt: new Date(),
      provider: provider.name,
    },
  });
  try {
    const input = await buildEInvoiceInput(inv);
    await prisma.eInvoice.update({
      where: { id: inv.id },
      data: { payload: input as unknown as Prisma.InputJsonValue },
    });
    const r = await callProvider(inv.branchId, () => provider.issue(input));
    await prisma.eInvoice.update({
      where: { id: inv.id },
      data: { ...issuedFields(r), status: "ISSUED" },
    });
    changed(inv.branchId, inv.id);
    // Phiếu hoàn lập khi hóa đơn chưa phát hành: giờ mới gửi điều chỉnh, hủy (2.2.4)
    await kickCorrections(inv.branchId, inv.id);
    return r;
  } catch (e) {
    await prisma.eInvoice.update({ where: { id: inv.id }, data: errorFields(e) });
    changed(inv.branchId, inv.id);
    if (isDataError(e)) throw new PermanentJobError(e.message);
    throw e;
  }
});

// ── Thay thế, điều chỉnh, hủy (2.1.10) ──

/** Dữ liệu hóa đơn điều chỉnh: không có dòng là điều chỉnh thông tin người mua. */
async function adjustmentInput(
  inv: EInvoice,
  c: EInvoiceCorrection,
  orderCode: string,
): Promise<EInvoiceInput> {
  const { tax } = (await getOrder(inv.branchId, inv.orderId)).totals;
  const lines = (c.lines as unknown as EInvoiceLine[] | null) ?? [];
  const totalBeforeTax = lines.reduce((a, l) => a + l.amountBeforeTax, 0);
  const totalTax = lines.reduce((a, l) => a + l.vatAmount, 0);
  const deduction = tax.method === "DEDUCTION";
  return {
    invoiceId: c.id,
    orderCode,
    issuedAt: new Date().toISOString(),
    invoiceType: deduction ? "VAT" : "SALES",
    pricesIncludeTax: tax.pricesIncludeTax,
    seller: await seller(inv.branchId),
    buyer: (c.buyer as EInvoiceBuyer | null) ?? buyerOf(inv),
    lines,
    taxBreakdown: deduction ? breakdown(lines) : [],
    totalBeforeTax,
    totalTax,
    total: totalBeforeTax + totalTax,
    paymentMethod: "",
  };
}

function breakdown(lines: EInvoiceLine[]) {
  const map = new Map<
    string,
    { vatRate: number | null; amountBeforeTax: number; vatAmount: number }
  >();
  for (const l of lines) {
    const k = String(l.vatRate);
    const b = map.get(k) ?? { vatRate: l.vatRate, amountBeforeTax: 0, vatAmount: 0 };
    b.amountBeforeTax += l.amountBeforeTax;
    b.vatAmount += l.vatAmount;
    map.set(k, b);
  }
  return [...map.values()];
}

/**
 * Hóa đơn nhận điều chỉnh, hủy: hóa đơn đã được thay thế thì là hóa đơn thay thế mới nhất
 * (KE-HOACH 5.4 "Quy tắc hoàn tiền"); chưa phát hành thì null.
 */
async function targetInvoiceId(inv: EInvoice): Promise<string | null> {
  const replaced = await prisma.eInvoiceCorrection.findFirst({
    where: { einvoiceId: inv.id, kind: "REPLACE", status: "ISSUED" },
    orderBy: { issuedAt: "desc" },
    select: { providerInvoiceId: true },
  });
  return replaced?.providerInvoiceId ?? inv.providerInvoiceId;
}

/** Yêu cầu trước của cùng hóa đơn còn chưa gửi xong: các yêu cầu gửi lần lượt theo thứ tự lập. */
async function earlierUnfinished(c: EInvoiceCorrection) {
  return prisma.eInvoiceCorrection.findFirst({
    where: {
      einvoiceId: c.einvoiceId,
      id: { not: c.id },
      status: { in: ["PENDING", "SENDING"] },
      OR: [{ createdAt: { lt: c.createdAt } }, { createdAt: c.createdAt, id: { lt: c.id } }],
    },
    select: { id: true },
  });
}

const AFTER: Record<EInvoiceCorrection["kind"], "REPLACED" | "ADJUSTED" | "CANCELLED"> = {
  REPLACE: "REPLACED",
  ADJUST: "ADJUSTED",
  CANCEL: "CANCELLED",
};

registerJobHandler(CORRECT_JOB, async (job) => {
  const { correctionId } = job.payload as { correctionId: string };
  const c = await prisma.eInvoiceCorrection.findUnique({
    where: { id: correctionId },
    include: { einvoice: { include: { order: { select: { code: true } } } } },
  });
  if (!c) throw new PermanentJobError("Không tìm thấy yêu cầu sửa hóa đơn");
  if (c.status === "ISSUED") return { already: true };
  const inv = c.einvoice;
  const target = await targetInvoiceId(inv);
  if (!target) throw new PermanentJobError("Hóa đơn gốc chưa phát hành");
  const provider = await providerFor(c.branchId);
  if (!provider) throw new PermanentJobError("Chưa bật phát hành hóa đơn điện tử");
  if (await earlierUnfinished(c)) throw new Error("Chờ yêu cầu sửa trước của hóa đơn này gửi xong");
  await prisma.eInvoiceCorrection.update({
    where: { id: c.id },
    data: { status: "SENDING", attempts: { increment: 1 } },
  });
  try {
    let r: EInvoiceIssued | null = null;
    if (c.kind === "CANCEL") {
      await callProvider(c.branchId, () => provider.cancel(target, c.reason));
    } else {
      const input =
        c.kind === "REPLACE"
          ? await buildEInvoiceInput(inv, {
              invoiceId: c.id,
              buyer: (c.buyer as EInvoiceBuyer | null) ?? null,
            })
          : await adjustmentInput(inv, c, inv.order.code);
      await prisma.eInvoiceCorrection.update({
        where: { id: c.id },
        data: { payload: input as unknown as Prisma.InputJsonValue },
      });
      r = await callProvider(c.branchId, () =>
        c.kind === "REPLACE"
          ? provider.replace(target, input, c.reason)
          : provider.adjust(target, input, c.reason),
      );
    }
    await prisma.$transaction([
      prisma.eInvoiceCorrection.update({
        where: { id: c.id },
        data: r
          ? { ...issuedFields(r), status: "ISSUED" }
          : { status: "ISSUED", issuedAt: new Date(), error: null, errorKind: null },
      }),
      prisma.eInvoice.update({ where: { id: inv.id }, data: { status: AFTER[c.kind] } }),
    ]);
    changed(c.branchId, inv.id);
    await kickCorrections(c.branchId, inv.id);
    return r ?? { cancelled: true };
  } catch (e) {
    await prisma.eInvoiceCorrection.update({ where: { id: c.id }, data: errorFields(e) });
    changed(c.branchId, inv.id);
    if (isDataError(e)) {
      await kickCorrections(c.branchId, inv.id);
      throw new PermanentJobError(e.message);
    }
    throw e;
  }
});

const correctionKey = (id: string) => `einvoice-correct:${id}`;

export async function queueCorrection(
  branchId: string,
  correctionId: string,
  label: string,
  tx?: Tx,
) {
  return enqueue(
    {
      branchId,
      type: CORRECT_JOB,
      payload: { correctionId },
      label,
      dedupeKey: correctionKey(correctionId),
      maxAttempts: MAX_ATTEMPTS,
    },
    tx,
  );
}

/**
 * Gửi yêu cầu sửa đang chờ sớm nhất của một hóa đơn, khi hóa đơn đã phát hành và đã bật nhà cung
 * cấp: phiếu hoàn lập lúc hóa đơn chưa phát hành, hoặc lúc yêu cầu trước chưa gửi xong (2.2.4).
 */
export async function kickCorrections(branchId: string, einvoiceId: string) {
  const inv = await prisma.eInvoice.findUnique({
    where: { id: einvoiceId },
    include: { order: { select: { code: true } } },
  });
  if (!inv || inv.status === "CANCELLED" || !(await targetInvoiceId(inv))) return null;
  if (!(await providerFor(branchId))) return null;
  const next = await prisma.eInvoiceCorrection.findFirst({
    where: { einvoiceId, status: { in: ["PENDING", "SENDING"] } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  if (!next) return null;
  const job = await prisma.outboxJob.findUnique({ where: { dedupeKey: correctionKey(next.id) } });
  if (!job) return queueCorrection(branchId, next.id, `Sửa hóa đơn ${inv.order.code}`);
  if (job.status === "FAILED" || job.status === "DONE") return retryJob(job.id);
  if (job.status !== "RUNNING") {
    await prisma.outboxJob.update({ where: { id: job.id }, data: { runAt: new Date() } });
    kickWorker();
  }
  return job;
}

/** Tra cứu tên, địa chỉ theo mã số thuế qua nhà cung cấp (2.1.8). */
export async function lookupTaxCode(branchId: string, taxCode: string) {
  const provider = await providerFor(branchId);
  if (!provider) return { found: false as const, message: "Chưa bật hóa đơn điện tử, nhập tay" };
  try {
    const r = await provider.lookupTaxCode(taxCode);
    return r
      ? { found: true as const, ...r }
      : { found: false as const, message: `Không tìm thấy mã số thuế ${taxCode}` };
  } catch {
    return { found: false as const, message: "Không tra cứu được (mất internet), nhập tay" };
  }
}
