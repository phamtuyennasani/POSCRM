import "server-only";
import { z } from "zod";
import { prisma, transaction, type Tx } from "@/lib/db";
import { badRequest, forbidden } from "@/lib/errors";
import { shopOrigin } from "@/modules/access/zone";
import { hashToken } from "@/modules/auth/session";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { publish } from "@/modules/realtime/bus";
import type { GatewayLink } from "@/generated/prisma/client";
import { bankConfigOf, bankConfigSchema } from "./methods";
import { GATEWAY_IDS, GATEWAYS, type Gateway } from "./gateway-names";
import { openSecret, sealSecret } from "./gateway-secret";
import { memoPrefix, transferMemo } from "./memo";
import { bankByBin, validateVietQrInput } from "./vietqr";

// Cài đặt các cổng báo tiền về theo chi nhánh (5.6.7, 5.6.9): Pay2S và SePay bật tắt riêng, bật cả hai
// cũng được. Mã QR luôn do phần mềm tự tạo theo chuẩn VietQR nên cổng nào trục trặc vẫn có mã để khách trả.

const provider = z.enum(GATEWAY_IDS);

export const gatewaySchema = bankConfigSchema.extend({
  provider,
  // Bỏ trống là giữ khóa đang lưu. Người dán hay chép cả chữ "Bearer" từ trang của cổng.
  key: z
    .string()
    .transform((v) => v.trim().replace(/^bearer\s+/i, ""))
    .refine((v) => v === "" || /^[\x21-\x7e]{8,500}$/.test(v), "Khóa chưa đúng, dán lại cả khóa")
    .optional(),
});
export const gatewaySwitchSchema = z.union([
  z.object({ provider, enabled: z.boolean() }).strict(),
  z.object({ autoPay: z.boolean() }).strict(),
  z.object({ qr: provider }).strict(),
]);

/** Người sửa cài đặt có được thu tiền không: khoản tự ghi thu đứng tên người đó. */
interface Editor {
  actor: AuditActor;
  canCollect: boolean;
}

/**
 * Đang bật tự ghi thu thì ai đổi được khóa hay tài khoản cũng làm đơn tự đóng được bằng tin báo của mình,
 * nên người đó phải có quyền thu tiền.
 */
function mayTouch(autoPay: boolean, canCollect: boolean) {
  if (autoPay && !canCollect)
    throw forbidden("Đang bật tự ghi thu nên cần quyền thu tiền để sửa cổng báo tiền");
}

/** Khóa còn dùng được. Đổi APP_SECRET thì khóa SePay không đọc lại được, coi như chưa có. */
const hasKey = (r: GatewayLink) =>
  r.provider === "SEPAY" ? !!openSecret(r.branchId, r.secret) : !!r.tokenHash;

/** Trong các cổng đang bật, cổng có tài khoản hiện trên mã QR. */
export const qrLink = <T extends Pick<GatewayLink, "enabled" | "forQr">>(rows: T[]) => {
  const on = rows.filter((r) => r.enabled);
  return on.find((r) => r.forQr) ?? on.at(0) ?? null;
};

/** Cài đặt để hiện trên trang Quản lý. Không bao giờ có khóa, chỉ cho biết đã lưu lúc nào. */
export async function gatewaySettings(branchId: string) {
  const [branch, rows, method] = await Promise.all([
    prisma.branch.findUniqueOrThrow({ where: { id: branchId }, select: { code: true } }),
    prisma.gatewayLink.findMany({ where: { branchId }, orderBy: { provider: "asc" } }),
    prisma.paymentMethod.findFirst({ where: { branchId, kind: "BANK" } }),
  ]);
  const guestHost = process.env.POS_GUEST_HOST;
  const origin = shopOrigin() ?? (guestHost ? "https://" + guestHost : null);
  return {
    autoPay: rows.at(0)?.autoPay ?? true,
    qr: (qrLink(rows)?.provider ?? null) as Gateway | null,
    methodActive: !!method?.active,
    sample: transferMemo(memoPrefix(branch.code), "DH-000123"),
    gateways: GATEWAY_IDS.map((id) => {
      const row = rows.find((r) => r.provider === id);
      return {
        id,
        enabled: !!row?.enabled,
        ready: !!row && hasKey(row), // đủ tài khoản và khóa, bật được ngay
        bank: row
          ? {
              bankBin: row.bankBin,
              bankName: row.bankName,
              accountNo: row.accountNo,
              accountName: row.accountName,
            }
          : bankConfigOf(method?.config),
        keyAt: row && hasKey(row) ? (row.tokenAt?.toISOString() ?? null) : null,
        lastAt: row?.lastAt?.toISOString() ?? null,
        lastNote: row?.lastNote ?? null,
        // null: máy chủ chưa có tên miền HTTPS
        webhook:
          origin && `${origin}/api/${id.toLowerCase()}?cn=${encodeURIComponent(branch.code)}`,
      };
    }),
  };
}
export type GatewaySettings = Awaited<ReturnType<typeof gatewaySettings>>;

const describe = (r: GatewayLink) => ({
  bat: r.enabled,
  tu_ghi_thu: r.autoPay,
  tai_khoan: `${r.bankName} ${r.accountNo} ${r.accountName}`.trim(),
});

/** Sửa cài đặt cổng của một chi nhánh, mỗi lúc một người. */
async function edit(actor: AuditActor, work: (tx: Tx, rows: GatewayLink[]) => Promise<unknown>) {
  const { branchId } = actor;
  await transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM branches WHERE id=${branchId} FOR UPDATE`;
    await work(tx, await tx.gatewayLink.findMany({ where: { branchId } }));
  });
  publish({ type: "payment.setup", branchId });
  return gatewaySettings(branchId);
}

/** Bật cổng. Cổng kia đang bật thì mã QR vẫn theo cổng kia, tránh đổi tài khoản nhận tiền ngoài ý muốn. */
async function turnOn(tx: Tx, rows: GatewayLink[], row: GatewayLink) {
  const others = { branchId: row.branchId, provider: { not: row.provider } };
  const running = rows.some((r) => r.provider !== row.provider && r.enabled);
  await tx.gatewayLink.updateMany({ where: others, data: { forQr: running } });
  return { enabled: true, forQr: !running };
}

/** Lưu tài khoản và khóa của một cổng. Lần đầu có đủ khóa thì bật luôn; sửa lại thì giữ bật hay tắt như cũ. */
export async function saveGateway(
  { actor, canCollect }: Editor,
  raw: z.input<typeof gatewaySchema>,
) {
  const { branchId, userId } = actor;
  if (!userId) throw forbidden();
  const { key, provider: id, ...input } = gatewaySchema.parse(raw);
  const invalid = validateVietQrInput({ bin: input.bankBin, accountNo: input.accountNo });
  if (invalid) throw badRequest(invalid);
  return edit(actor, async (tx, rows) => {
    const old = rows.find((r) => r.provider === id);
    if (!key && !(old && hasKey(old)))
      throw badRequest(`Dán khóa lấy từ ${GATEWAYS[id]} trước khi lưu`);
    const shared = old ?? rows.at(0);
    const autoPay = shared?.autoPay ?? canCollect;
    mayTouch(autoPay, canCollect);
    const data = {
      ...input,
      bankName: input.bankName || bankByBin(input.bankBin)?.short || "",
      accountName: input.accountName.toUpperCase(),
      ...(key
        ? {
            tokenAt: new Date(),
            ...(id === "SEPAY"
              ? { secret: sealSecret(branchId, key) }
              : { tokenHash: hashToken(key) }),
          }
        : {}),
    };
    let saved = await tx.gatewayLink.upsert({
      where: { branchId_provider: { branchId, provider: id } },
      create: {
        branchId,
        provider: id,
        autoPay,
        operatorId: shared?.operatorId ?? userId,
        ...data,
      },
      update: data,
    });
    // Lần đầu có đủ khóa, hoặc dán lại khóa sau khi khóa cũ hỏng, thì bật luôn như nút bấm ghi
    if (!saved.enabled && !(old && hasKey(old)))
      saved = await tx.gatewayLink.update({
        where: { branchId_provider: { branchId, provider: id } },
        data: await turnOn(tx, rows, saved),
      });
    if (canCollect)
      await tx.gatewayLink.updateMany({ where: { branchId }, data: { operatorId: userId } });
    // Nhật ký chỉ ghi là có đổi khóa, không ghi khóa
    await writeAudit(tx, actor, {
      action: "gateway.save",
      entityType: "gateway",
      entityId: branchId,
      entityLabel: `${GATEWAYS[id]} báo tiền về`,
      before: old ? describe(old) : undefined,
      after: { ...describe(saved), khoa: key ? "Đã đổi" : "Giữ nguyên" },
      sensitive: true,
    });
  });
}

/** Các nút gạt trên thẻ: bật tắt từng cổng, tự ghi thu (chung cho mọi cổng), tài khoản trên mã QR. */
export async function switchGateway(
  { actor, canCollect }: Editor,
  input: z.infer<typeof gatewaySwitchSchema>,
) {
  const { branchId, userId } = actor;
  if (!userId) throw forbidden();
  return edit(actor, async (tx, rows) => {
    const find = (id: Gateway) => {
      const row = rows.find((r) => r.provider === id);
      if (!row || !hasKey(row))
        throw badRequest(`Cài tài khoản và khóa của ${GATEWAYS[id]} trước khi bật`);
      return row;
    };
    const log = (label: string, before: object, after: object) =>
      writeAudit(tx, actor, {
        action: "gateway.save",
        entityType: "gateway",
        entityId: branchId,
        entityLabel: label,
        before,
        after,
        sensitive: true,
      });
    if ("autoPay" in input) {
      const { autoPay } = input;
      if (!rows.length) throw badRequest("Cài một cổng báo tiền về trước");
      if (autoPay && !canCollect) throw forbidden("Cần quyền thu tiền để bật tự ghi thu");
      await tx.gatewayLink.updateMany({
        where: { branchId },
        data: { autoPay, ...(autoPay ? { operatorId: userId } : {}) },
      });
      return log(
        "Tự ghi thu khi tiền về",
        { tu_ghi_thu: rows[0].autoPay },
        { tu_ghi_thu: autoPay },
      );
    }
    if ("qr" in input) {
      const row = find(input.qr);
      if (!row.enabled) throw badRequest(`${GATEWAYS[input.qr]} đang tắt`);
      const before = qrLink(rows);
      for (const r of rows)
        await tx.gatewayLink.updateMany({
          where: { branchId, provider: r.provider },
          data: { forQr: r === row },
        });
      return log(
        "Tài khoản trên mã QR",
        { tai_khoan: before && describe(before).tai_khoan },
        { tai_khoan: describe(row).tai_khoan },
      );
    }
    const { provider: id, enabled } = input;
    const old = rows.find((r) => r.provider === id);
    if (!enabled && !old?.enabled) return;
    const row = enabled ? find(id) : old!;
    if (row.enabled === enabled) return;
    if (enabled) mayTouch(row.autoPay, canCollect);
    const saved = await tx.gatewayLink.update({
      where: { branchId_provider: { branchId, provider: id } },
      data: enabled ? await turnOn(tx, rows, row) : { enabled: false },
    });
    if (enabled && canCollect)
      await tx.gatewayLink.updateMany({ where: { branchId }, data: { operatorId: userId } });
    await log(`${GATEWAYS[id]} báo tiền về`, describe(row), describe(saved));
  });
}
