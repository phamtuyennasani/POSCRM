import "server-only";
import { z } from "zod";
import { prisma, type Tx } from "@/lib/db";
import { badRequest, notFound } from "@/lib/errors";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { Prisma, type PaymentMethodKind } from "@/generated/prisma/client";
import { bankByBin, validateVietQrInput } from "./vietqr";

// Hình thức thanh toán của quán (1B.3.1, 1B.3.4): tiền mặt, chuyển khoản VietQR, thẻ, app đối soát.
// Mỗi loại một dòng, phần mềm tự tạo khi chưa có; trang Cài đặt chung → Thanh toán sửa tên, bật tắt,
// tài khoản nhận chuyển khoản và danh sách máy POS. "App đối soát" luôn có sẵn nhưng chỉ dùng cho đơn từ
// app giao đồ ăn (2.7.2, quyết định 80) nên không bật tắt.

type Db = Tx | typeof prisma;

const DEFAULTS: { kind: PaymentMethodKind; name: string; active: boolean }[] = [
  { kind: "CASH", name: "Tiền mặt", active: true },
  { kind: "BANK", name: "Chuyển khoản", active: true },
  { kind: "CARD", name: "Thẻ", active: true },
  { kind: "APP", name: "App đối soát", active: true },
];

export const bankConfigSchema = z.object({
  bankBin: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Mã ngân hàng (BIN) gồm 6 chữ số"),
  bankName: z.string().trim().max(100).default(""),
  accountNo: z
    .string()
    .trim()
    .regex(/^[0-9A-Za-z]{4,19}$/, "Số tài khoản chỉ gồm chữ số, từ 4 đến 19 ký tự"),
  accountName: z.string().trim().max(100).default(""),
});
export type BankConfig = z.infer<typeof bankConfigSchema>;

export const cardConfigSchema = z.object({
  terminals: z.array(z.string().trim().min(1).max(100)).max(10).default([]),
});

export const methodUpdateSchema = z.object({
  name: z.string().trim().min(1, "Chưa nhập tên hình thức").max(100),
  active: z.boolean(),
  config: z.record(z.string(), z.unknown()).nullable().optional(),
});

export function bankConfigOf(config: unknown): BankConfig | null {
  const r = bankConfigSchema.safeParse(config ?? {});
  return r.success ? r.data : null;
}

export function terminalsOf(config: unknown): string[] {
  const r = cardConfigSchema.safeParse(config ?? {});
  return r.success ? r.data.terminals : [];
}

/** Tạo các hình thức mặc định còn thiếu của chi nhánh. */
export async function ensurePaymentMethods(branchId: string, db: Db = prisma) {
  const rows = await db.paymentMethod.findMany({ where: { branchId } });
  const missing = DEFAULTS.filter((d) => !rows.some((r) => r.kind === d.kind));
  if (missing.length) {
    await db.paymentMethod.createMany({
      data: missing.map((d) => ({
        branchId,
        kind: d.kind,
        name: d.name,
        active: d.active,
        sortOrder: DEFAULTS.indexOf(d) + 1,
      })),
      skipDuplicates: true,
    });
  }
  const available = await db.paymentMethod.findMany({
    where: { branchId },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
  return available.filter((r): r is typeof r & { kind: "CASH" | "BANK" | "CARD" | "APP" } =>
    DEFAULTS.some((d) => d.kind === r.kind),
  );
}

/** Hình thức dùng được cho một đơn: app đối soát theo loại đơn, các hình thức khác theo cài đặt. */
export function methodUsable(
  m: { kind: PaymentMethodKind; active: boolean },
  order: { appOrderCode: string | null },
) {
  return m.kind === "APP"
    ? !!order.appOrderCode
    : m.active && DEFAULTS.some((d) => d.kind === m.kind);
}

/** Danh sách cho màn thu ngân và trang cài đặt, kèm cấu hình đã kiểm tra. */
export async function listPaymentMethods(branchId: string, onlyActive = false) {
  const rows = await ensurePaymentMethods(branchId);
  return rows
    .map((r) => (r.kind === "APP" ? { ...r, active: true } : r))
    .filter((r) => !onlyActive || r.active)
    .map((r) => ({
      id: r.id,
      kind: r.kind,
      name: r.name,
      active: r.active,
      bank: r.kind === "BANK" ? bankConfigOf(r.config) : null,
      terminals: r.kind === "CARD" ? terminalsOf(r.config) : [],
    }));
}
export type PaymentMethodView = Awaited<ReturnType<typeof listPaymentMethods>>[number];

export async function updatePaymentMethod(
  actor: AuditActor,
  id: string,
  raw: z.input<typeof methodUpdateSchema>,
) {
  const input = methodUpdateSchema.parse(raw);
  return prisma.$transaction(async (tx) => {
    const row = await tx.paymentMethod.findFirst({ where: { id, branchId: actor.branchId } });
    if (!row || !DEFAULTS.some((d) => d.kind === row.kind))
      throw notFound("Không tìm thấy hình thức thanh toán");
    if (row.kind === "APP") input.active = true;
    let config: Record<string, unknown> | null = (row.config as Record<string, unknown>) ?? null;
    if (input.config !== undefined) {
      if (row.kind === "BANK") {
        if (input.config === null) config = null;
        else {
          const r = bankConfigSchema.safeParse(input.config);
          if (!r.success) throw badRequest(r.error.issues[0]?.message ?? "Tài khoản không hợp lệ");
          const err = validateVietQrInput({ bin: r.data.bankBin, accountNo: r.data.accountNo });
          if (err) throw badRequest(err);
          config = {
            ...r.data,
            bankName: r.data.bankName || bankByBin(r.data.bankBin)?.short || "",
            accountName: r.data.accountName.toUpperCase(),
          };
        }
      } else if (row.kind === "CARD") {
        const r = cardConfigSchema.safeParse(input.config ?? {});
        if (!r.success) throw badRequest("Tên máy POS không hợp lệ");
        config = { terminals: [...new Set(r.data.terminals)] };
      }
    }
    if (!input.active && row.active) {
      const others = await tx.paymentMethod.count({
        where: { branchId: actor.branchId, active: true, kind: { not: "APP" }, id: { not: id } },
      });
      if (others === 0) throw badRequest("Phải còn ít nhất một hình thức thanh toán đang dùng");
    }
    const saved = await tx.paymentMethod.update({
      where: { id },
      data: {
        name: input.name,
        active: input.active,
        config: config === null ? Prisma.DbNull : (config as Prisma.InputJsonValue),
      },
    });
    const describe = (r: { name: string; active: boolean; config: unknown }) => ({
      ten: r.name,
      dang_dung: r.active,
      ...(row.kind === "BANK"
        ? {
            tai_khoan: (() => {
              const b = bankConfigOf(r.config);
              return b ? `${b.bankName} ${b.accountNo} ${b.accountName}`.trim() : "Chưa cài";
            })(),
          }
        : {}),
      ...(row.kind === "CARD" ? { may_pos: terminalsOf(r.config).join(", ") || "—" } : {}),
    });
    await writeAudit(tx, actor, {
      action: "payment_method.save",
      entityType: "payment_method",
      entityId: id,
      entityLabel: row.name,
      before: describe(row),
      after: describe(saved),
    });
    return saved;
  });
}
