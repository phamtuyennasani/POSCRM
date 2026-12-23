import { workplace } from "@/modules/auth/branch-access";
import { depositRelations, depositSummary } from "@/modules/payments/deposit";
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { prisma, transaction, type Tx } from "@/lib/db";
import { badRequest, conflict, forbidden, isAppError, notFound, ruleViolation } from "@/lib/errors";
import { memoCodes, memoKey, memoPrefix } from "@/modules/payments/memo";
import type { CreditReason } from "@/modules/payments/credit-labels";
import { transferContent } from "@/modules/payments/vietqr";
import { collectPayment } from "@/modules/payments/payments";
import { isHeld } from "@/modules/payments/hold";
import type { Gateway } from "@/modules/payments/gateway-names";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { publish } from "@/modules/realtime/bus";
import { P } from "@/modules/auth/permissions";
import { Prisma, type BankCredit } from "@/generated/prisma/client";

// Tiền về tài khoản của quán (5.6). Mọi nguồn báo (bộ chuyển tiếp chung, Pay2S, SePay) đi chung một đường:
// ghi khoản tiền một lần duy nhất, tìm đơn theo nội dung và số tiền, khớp đủ thì tự ghi thu nếu quán
// cho phép, còn lại nằm trong danh sách chờ thu ngân hoặc quản lý xử lý.

export const creditInput = z
  .object({
    branchCode: z.string().trim().toUpperCase().min(1).max(10).optional(),
    reference: z.string().trim().min(1).max(100),
    memo: z.string().trim().min(1).max(160),
    amount: z.int().positive().max(2000000000),
    direction: z.literal("IN"),
    currency: z.literal("VND"),
  })
  .strict();
export function signedCredit(body: string, timestamp: string, sig: string) {
  const secret = process.env.POS_CREDIT_SECRET;
  if (
    !secret ||
    secret.length < 32 ||
    !/^\d{10}$/.test(timestamp) ||
    Math.abs(Date.now() / 1000 - Number(timestamp)) > 300 ||
    !/^([0-9a-f]{64})$/.test(sig)
  )
    throw forbidden();
  const expected = createHmac("sha256", secret)
    .update(timestamp + "." + body)
    .digest();
  if (!timingSafeEqual(expected, Buffer.from(sig, "hex"))) throw forbidden();
  try {
    return creditInput.parse(JSON.parse(body));
  } catch {
    throw badRequest("Báo có không hợp lệ");
  }
}

const OPEN = ["MATCHED", "UNMATCHED"];

/**
 * Ghi khoản tiền về vào một đơn. Máy tự ghi (`automatic`) chỉ khi khớp đủ. Thu ngân ghi được cả khoản
 * thiếu (đơn còn phải thu tiếp) và khoản thừa (chỉ ghi phần còn phải thu); `collect` là số tiền người đó
 * đã thấy và đồng ý trên màn hình, khác với số máy chủ vừa tính thì dừng lại để xem lại.
 */
export async function applyCredit(
  a: AuditActor,
  id: string,
  orderId: string,
  automatic = false,
  collect?: number,
) {
  const { branchId } = a;
  const c = await prisma.bankCredit.findFirst({ where: { branchId, id } });
  if (!c || c.paymentId || !OPEN.includes(c.status) || (automatic && c.orderId !== orderId))
    throw ruleViolation("Khoản này đã xử lý hoặc không còn khớp");
  const method = await prisma.paymentMethod.findFirst({
    where: { branchId, active: true, kind: "BANK" },
  });
  const o = await prisma.order.findFirst({
    where: { id: orderId, branchId, status: "OPEN" },
    include: depositRelations,
  });
  const due = o ? depositSummary(o).due : 0;
  const amount = Math.min(c.amount, due);
  if (
    !method ||
    !o ||
    amount <= 0 ||
    amount !== (collect ?? c.amount) ||
    (!collect && due !== amount)
  )
    throw ruleViolation("Kiểm tra phương thức và số còn phải thu");
  return collectPayment(
    a,
    orderId,
    o.version,
    {
      methodId: method.id,
      amount,
      // Pay2S, SePay theo cài đặt "Tự in hóa đơn khi thu đủ tiền"; bộ chuyển tiếp chung luôn in như trước
      print: c.source === "CREDIT" ? true : undefined,
      openDrawer: false,
      reference: transferContent(o.code),
    },
    `incoming-${id}-${o.version}`,
    { id, automatic },
  );
}

/** Tiền về sau khi thu ngân đã tự bấm "Đã nhận tiền": nối vào khoản thu đó, không thu thêm lần nữa. */
export async function linkCredit(a: AuditActor, id: string) {
  const result = await transaction(async (tx) => {
    const c = await tx.bankCredit.findFirst({
      where: { branchId: a.branchId, id, paymentId: null, status: { in: OPEN } },
    });
    if (!c?.orderId) throw ruleViolation("Khoản này đã xử lý hoặc chưa rõ thuộc đơn nào");
    const [payment] = await unlinkedPayments(tx, a.branchId, [c]);
    if (!payment)
      throw ruleViolation(
        "Đơn này không có khoản chuyển khoản nào cùng số tiền đang chờ đối chiếu",
      );
    const order = await tx.order.findUniqueOrThrow({
      where: { id: c.orderId },
      select: { code: true },
    });
    const r = await tx.bankCredit.updateMany({
      where: { id, paymentId: null, status: { in: OPEN } },
      data: {
        paymentId: payment.id,
        status: "PAID",
        applied: payment.amount,
        handledBy: a.userId,
        handledAt: new Date(),
        note: "Đối chiếu với khoản đã thu tay",
      },
    });
    if (r.count !== 1) throw ruleViolation("Khoản này đã xử lý");
    await writeAudit(tx, a, {
      action: "credit.link",
      entityType: "bank_credit",
      entityId: id,
      entityLabel: `Đơn ${order.code}`,
      after: { so_tien: c.amount, noi_dung: c.memo },
    });
    return { orderId: c.orderId };
  });
  publish({ branchId: a.branchId, type: "credit.changed", data: { orderId: result.orderId } });
  return { ok: true };
}

/** Khoản không thuộc đơn nào (tiền riêng, khách nhầm, đã trả lại khách): đóng lại kèm lý do. */
export async function closeCredit(a: AuditActor, id: string, reason: string) {
  await transaction(async (tx) => {
    const c = await tx.bankCredit.findFirst({ where: { branchId: a.branchId, id } });
    if (!c) throw notFound("Không tìm thấy khoản tiền về");
    const r = await tx.bankCredit.updateMany({
      where: { id, paymentId: null, status: { in: OPEN } },
      data: { status: "CLOSED", note: reason, handledBy: a.userId, handledAt: new Date() },
    });
    if (r.count !== 1) throw ruleViolation("Khoản này đã xử lý");
    await writeAudit(tx, a, {
      action: "credit.close",
      entityType: "bank_credit",
      entityId: id,
      entityLabel: `Tiền về ${c.memo || c.reference}`.slice(0, 190),
      after: { so_tien: c.amount, noi_dung: c.memo },
      reason,
      sensitive: true,
    });
  });
  publish({ branchId: a.branchId, type: "credit.changed" });
  return { ok: true };
}

/** Khoản chuyển khoản thu tay, cùng đơn và cùng số tiền, chưa nối với khoản tiền về nào. */
export async function unlinkedPayments(
  db: Tx | typeof prisma,
  branchId: string,
  credits: { orderId: string | null; amount: number }[],
) {
  const pairs = credits.flatMap((c) =>
    c.orderId ? [{ orderId: c.orderId, amount: c.amount }] : [],
  );
  if (!pairs.length) return [];
  const rows = await db.payment.findMany({
    where: { branchId, kind: "BANK", voidedAt: null, OR: pairs },
    select: { id: true, orderId: true, amount: true },
    orderBy: { createdAt: "asc" },
  });
  const used = await db.bankCredit.findMany({
    where: { paymentId: { in: rows.map((r) => r.id) } },
    select: { paymentId: true },
  });
  const taken = new Set(used.map((u) => u.paymentId));
  return rows.filter((r) => !taken.has(r.id));
}

// Mã chi nhánh nằm trong nội dung đã ký. Không suy đoán từ mã đơn vì các cơ sở
// có thể cùng phát hành DH-000001.
export async function receiveBranchCredit(d: z.infer<typeof creditInput>) {
  const candidates = await prisma.branch.findMany({
    where: { active: true, deletedAt: null, ...(d.branchCode ? { code: d.branchCode } : {}) },
    select: { id: true },
    take: 2,
  });
  if (candidates.length !== 1) throw badRequest("Cần đúng mã chi nhánh trong báo có.");
  return receiveCredit(candidates[0].id, d);
}
export async function receiveCredit(branchId: string, d: z.infer<typeof creditInput>) {
  return receive(
    { home: branchId, sharing: [branchId], bareCode: true, exact: true },
    {
      source: "CREDIT",
      reference: d.reference,
      memo: d.memo,
      amount: d.amount,
    },
  );
}

/** Khoản tiền có thể thuộc về những chi nhánh nào. */
export interface CreditScope {
  home: string; // chi nhánh nhận báo; khoản không rõ của ai thì nằm ở đây
  sharing: string[]; // các chi nhánh dùng chung tài khoản nhận, gồm cả `home`
  watching?: string[]; // các cổng đang cùng theo dõi tài khoản nhận
  bareCode: boolean; // nội dung chỉ có mã đơn, không có mã chi nhánh, vẫn đủ chắc chắn
  exact?: boolean; // nội dung phải đúng nguyên mã đơn, không chấp nhận chữ thừa (bộ chuyển tiếp chung)
}
export interface IncomingCredit {
  source: "CREDIT" | Gateway;
  reference: string;
  externalId?: string;
  bankRef?: string | null;
  accountNo?: string;
  memo: string;
  amount: number;
}

type Place = { id: string; code: string };
type Target = { branchId: string; orderCode: string | null; reason: CreditReason | null };

/** Đọc nội dung để biết khoản tiền thuộc chi nhánh nào, đơn nào. Chưa xét số tiền. */
function locate(scope: CreditScope, places: Place[], memo: string): Target {
  const at = (branchId: string, orderCode: string | null, reason: CreditReason | null = null) => ({
    branchId,
    orderCode,
    reason,
  });
  const codes = memoCodes(
    memo,
    places.map((p) => memoPrefix(p.code)),
  );
  if (!codes.length) return at(scope.home, null, "NO_CODE");
  if (codes.length > 1) return at(scope.home, null, "MANY");
  const [{ prefix, orderCode }] = codes;
  if (scope.exact && memo !== transferContent(orderCode)) return at(scope.home, null, "NO_CODE");
  if (prefix === null) return at(scope.home, orderCode, scope.bareCode ? null : "NO_BRANCH");
  const owners = places.filter((p) => memoPrefix(p.code) === prefix);
  if (owners.length !== 1) return at(scope.home, null, "NO_BRANCH");
  // Chi nhánh khác không nhận tiền vào tài khoản này nên không tự chuyển sang đó
  if (!scope.sharing.includes(owners[0].id)) return at(scope.home, null, "OTHER_BRANCH");
  return at(owners[0].id, orderCode);
}

/** Những gì cần biết về đơn để xét một khoản tiền về. */
export const creditOrder = {
  id: true,
  code: true,
  status: true,
  appOrderCode: true,
  total: true,
  paidTotal: true,
  ...depositRelations,
} satisfies Prisma.OrderSelect;

/** Vì sao khoản tiền này không khớp đủ với đơn; null là khớp. */
export function orderReason(
  o: Prisma.OrderGetPayload<{ select: typeof creditOrder }>,
  amount: number,
): CreditReason | null {
  if (o.appOrderCode) return "APP";
  if (o.status === "CANCELLED") return "CANCELLED";
  if (o.status === "MERGED") return "MERGED";
  if (o.status !== "OPEN") return "PAID";
  const { due } = depositSummary(o);
  return amount < due ? "SHORT" : amount > due ? "OVER" : null;
}

async function judge(tx: Tx, t: Target, amount: number) {
  const no = (reason: CreditReason, orderId: string | null = null) => ({
    orderId,
    status: "UNMATCHED",
    reason,
  });
  if (!t.orderCode) return no(t.reason ?? "NO_CODE");
  const o = await tx.order.findUnique({
    where: { branchId_code: { branchId: t.branchId, code: t.orderCode } },
    select: creditOrder,
  });
  if (!o) return no("NO_ORDER");
  const reason = orderReason(o, amount);
  // Thiếu mã chi nhánh thì phải nói trước, vì chưa chắc đúng đơn; đơn đã đóng thì lý do đó rõ hơn
  if (t.reason && o.status === "OPEN") return no(t.reason, o.id);
  if (reason) return no(reason, o.id);
  return { orderId: o.id, status: "MATCHED", reason: null };
}

/** Ghi khoản tiền đúng một lần rồi tự thu nếu khớp đủ. Báo lại cùng giao dịch thì trả về khoản đã có. */
export async function receive(scope: CreditScope, d: IncomingCredit) {
  const memo = d.memo.toUpperCase().trim().slice(0, 500);
  const places = await prisma.branch.findMany({
    where: { active: true, deletedAt: null },
    select: { id: true, code: true },
  });
  const target = locate(scope, places, memo);
  const { branchId } = target;
  const same = (old: BankCredit) => {
    // Khoản do cổng kia ghi trước thì nội dung giữ theo cổng kia, hai cổng có thể chép khác nhau đôi chút
    if (old.amount !== d.amount || (old.memo !== memo && old.secondId !== d.externalId))
      throw conflict("Mã báo có đã dùng với thông tin khác");
    return old;
  };
  const known = (db: Tx | typeof prisma, id: string) =>
    db.bankCredit.findFirst({ where: { OR: [{ externalId: id }, { secondId: id }] } });
  // Khóa mọi chi nhánh dùng chung tài khoản, theo một thứ tự, để hai cổng báo cùng lúc phải lần lượt vào
  const lock = [...new Set([scope.home, branchId, ...scope.sharing])].sort();
  let credit: BankCredit;
  try {
    credit = await transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM branches WHERE id IN (${Prisma.join(lock)}) ORDER BY id FOR UPDATE`;
      const old = d.externalId
        ? await known(tx, d.externalId)
        : await tx.bankCredit.findUnique({
            where: { branchId_reference: { branchId, reference: d.reference } },
          });
      if (old) return same(old);
      const twin = await reportedElsewhere(tx, scope, d, memo, places);
      if (twin)
        return tx.bankCredit.update({ where: { id: twin.id }, data: { secondId: d.externalId } });
      // Liên kết lại tài khoản thì nơi báo có thể cấp mã mới cho giao dịch cũ; mã của ngân hàng không đổi
      const again =
        d.accountNo && d.bankRef
          ? await tx.bankCredit.findFirst({
              where: { accountNo: d.accountNo, bankRef: d.bankRef, amount: d.amount, memo },
            })
          : null;
      if (again) return again;
      return tx.bankCredit.create({
        data: { ...d, branchId, memo, ...(await judge(tx, target, d.amount)) },
      });
    });
  } catch (e) {
    // Hai lượt báo cùng giao dịch tới cùng lúc: lượt sau dùng lại bản ghi của lượt trước
    const lost = e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
    const old = lost && d.externalId ? await known(prisma, d.externalId) : null;
    if (!old) throw e;
    credit = same(old);
  }
  if (credit.status === "MATCHED" && credit.orderId) await autoCollect(credit, credit.orderId);
  const saved = await prisma.bankCredit.findUniqueOrThrow({ where: { id: credit.id } });
  publish({
    branchId: saved.branchId,
    type: "credit.changed",
    data: { orderId: saved.orderId, paid: saved.status === "PAID" },
  });
  return saved;
}

// SePay thôi gửi lại tin đã quá 5 giờ (trang Xử lý lỗi), nên tin tới muộn hơn nữa là của lần chuyển khác
const TWIN_HOURS = 6;

/**
 * Pay2S và SePay cùng theo dõi một tài khoản thì mỗi lần khách chuyển có hai tin báo, mang hai mã khác
 * nhau. Tìm khoản cổng kia đã ghi mà cổng này chưa báo: cùng tài khoản, cùng số tiền, cùng mã của ngân
 * hàng hoặc cùng mã đơn. Mỗi khoản chỉ ghép một lần, nên hai người cùng chuyển số tiền bằng nhau cho một
 * đơn vẫn ra đúng hai khoản. Nội dung không có mã đơn ("chuyen tien") thì chỉ ghép khi cổng kia đang bật,
 * tức là chắc chắn có báo khoản này; nếu không, hai khách khác nhau có thể bị gộp làm một.
 */
async function reportedElsewhere(
  tx: Tx,
  scope: CreditScope,
  d: IncomingCredit,
  memo: string,
  places: Place[],
) {
  if (!d.externalId || !d.accountNo || d.source === "CREDIT") return null;
  const rows = await tx.bankCredit.findMany({
    where: {
      accountNo: d.accountNo,
      amount: d.amount,
      source: { notIn: ["CREDIT", d.source] },
      secondId: null,
      createdAt: { gte: new Date(Date.now() - TWIN_HOURS * 3_600_000) },
    },
    orderBy: { createdAt: "asc" },
  });
  const prefixes = places.map((p) => memoPrefix(p.code));
  const key = memoKey(memo, prefixes);
  const coded = memoCodes(memo, prefixes).length > 0;
  // Mã ngân hàng khác nhau chưa đủ để coi là hai lần chuyển: tài liệu hai cổng không hứa ghi cùng một dạng
  return (
    rows.find((r) => !!d.bankRef && r.bankRef === d.bankRef) ??
    rows.find(
      (r) => memoKey(r.memo, prefixes) === key && (coded || !!scope.watching?.includes(r.source)),
    ) ??
    null
  );
}

/** Người đứng tên khoản tự thu: người đã bật tùy chọn này và vẫn còn quyền thu tiền tại chi nhánh. */
async function autoOperator(branchId: string, source: string) {
  const policy =
    source === "CREDIT"
      ? await prisma.guestPolicy.findFirst({
          where: { branchId, autoPay: true },
          select: { operatorId: true },
        })
      : await prisma.gatewayLink.findFirst({
          where: { branchId, enabled: true, autoPay: true },
          select: { operatorId: true },
        });
  if (!policy) return null;
  const userId = policy.operatorId;
  const account = await prisma.userBranchRole.findFirst({
    where: {
      ...workplace(branchId),
      userId,
      user: { active: true, deletedAt: null },
      role: {
        branchId,
        deletedAt: null,
        permissions: { some: { permission: P.PAYMENT, scope: "ALL" } },
      },
    },
  });
  if (!account) return null;
  const left = await prisma.employee.count({
    where: { branchId, userId, leftOn: { not: null } },
  });
  return left ? null : userId;
}

/** Phục vụ đã báo khách lấy hóa đơn công ty nhưng chưa ai nhập thông tin: chưa được tự đóng đơn. */
async function needsBuyer(branchId: string, orderId: string) {
  const asked = await prisma.paymentRequest.count({
    where: { activeOrderId: orderId, invoice: true },
  });
  if (!asked) return false;
  const known = await prisma.guestForm.count({
    where: { branchId, orderId, kind: "INVOICE", status: { in: ["SUBMITTED", "DRAFT"] } },
  });
  return known === 0;
}

async function autoCollect(credit: BankCredit, orderId: string) {
  const { id, branchId, source } = credit;
  const userId = await autoOperator(branchId, source);
  if (!userId) return;
  let note: string | null = null;
  if (isHeld(orderId) || (await needsBuyer(branchId, orderId)))
    note = "Khách cần hóa đơn công ty, nhập thông tin rồi bấm ghi thu";
  else
    try {
      const actor = { branchId, userId, userName: "Đối soát tự động", deviceName: "Báo có" };
      // Có người vừa sửa đơn đúng lúc tiền về: đọc lại đơn và thử thêm một lần
      await applyCredit(actor, id, orderId, true).catch((e) => {
        if (isAppError(e) && e.code === "VERSION_CONFLICT")
          return applyCredit(actor, id, orderId, true);
        throw e;
      });
    } catch (e) {
      // Khoản tiền vẫn chờ để thu ngân kiểm tra, ví dụ chưa mở ca, giá vừa đổi, còn món chưa xác nhận.
      if (!isAppError(e)) console.error("[tien-ve] chưa tự ghi thu được", e);
      note = isAppError(e)
        ? e.message.slice(0, 255)
        : "Chưa tự ghi thu được, thu ngân kiểm tra lại";
    }
  if (note) await prisma.bankCredit.updateMany({ where: { id, paymentId: null }, data: { note } });
}
