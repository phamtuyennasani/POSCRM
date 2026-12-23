import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { isAppError } from "@/lib/errors";
import type { GatewayLink } from "@/generated/prisma/client";
import { receive, type CreditScope } from "@/modules/guest/credit";
import { GATEWAYS, type Gateway } from "./gateway-names";

// Phần chung khi nhận tin của các cổng báo tiền về (5.6.6, 5.6.9). Mỗi cổng có một tệp riêng để kiểm tra
// chữ ký và đọc gói tin theo tài liệu của cổng đó, rồi đưa về cùng một dạng ở đây.

/** Một khoản tiền vào, đã đọc từ gói tin của cổng. */
export interface Incoming {
  id: string; // mã giao dịch của cổng, không đổi qua các lần gửi lại
  account: string; // số tài khoản ngân hàng nhận tiền
  virtual?: string; // số tài khoản ảo khách chuyển vào, nếu có
  bankRef: string | null;
  memo: string;
  amount: number;
}
/** `out`: tiền ra, không liên quan việc thu. `test`: tin gửi thử của cổng. `bad`: không đọc được. */
export type Packet = Incoming | "out" | "test" | "bad";

/** Số tiền nguyên đồng, dương. Có cổng gửi dạng chữ số trong ngoặc kép. */
export const wholeAmount = z
  .union([
    z.number().int(),
    z
      .string()
      .regex(/^\d{1,15}$/)
      .transform(Number),
  ])
  .refine((v) => v > 0 && v <= 2_000_000_000);

/** Cổng đang bật của đúng chi nhánh trên địa chỉ webhook. */
export async function openGateway(provider: Gateway, branchCode: string | null) {
  if (!branchCode) return null;
  return prisma.gatewayLink.findFirst({
    where: {
      provider,
      enabled: true,
      branch: { code: branchCode.toUpperCase(), active: true, deletedAt: null },
    },
  });
}

export const accountKey = (v: string | null | undefined) =>
  (v ?? "").replace(/\s/g, "").toUpperCase();

/**
 * Ghi các giao dịch của một gói. Trả false khi có giao dịch không đọc được, để cổng gửi lại và người
 * quản lý thấy lỗi trong lịch sử webhook; các giao dịch khác của gói vẫn được ghi, gửi lại không ghi trùng.
 */
export async function receivePackets(link: GatewayLink, packets: Packet[]) {
  const name = GATEWAYS[link.provider as Gateway];
  const [places, sharing] = await Promise.all([
    prisma.branch.count({ where: { active: true, deletedAt: null } }),
    prisma.gatewayLink.findMany({
      where: {
        enabled: true,
        bankBin: link.bankBin,
        accountNo: link.accountNo,
        branch: { active: true, deletedAt: null },
      },
      select: { branchId: true, provider: true },
    }),
  ]);
  const scope: CreditScope = {
    home: link.branchId,
    sharing: sharing.map((s) => s.branchId),
    watching: sharing.map((s) => s.provider),
    // Quán một chi nhánh thì "DH000123" in từ trước khi bật cổng vẫn chỉ thuộc về một đơn
    bareCode: places === 1,
  };
  const mine = accountKey(link.accountNo);
  let failed = 0;
  let strange: string | null = null;
  let tested = false;
  for (const p of packets) {
    if (p === "out") continue;
    if (p === "bad") failed += 1;
    else if (p === "test") tested = true;
    // Mã QR của chi nhánh chỉ dẫn tới tài khoản đã khai. Giao dịch của tài khoản khác (tài khoản riêng
    // của chủ quán, chi nhánh khác) không đưa lên màn thu ngân.
    else if (accountKey(p.account) !== mine && accountKey(p.virtual) !== mine)
      strange = accountKey(p.virtual) || accountKey(p.account);
    else
      try {
        await receive(scope, {
          source: link.provider as Gateway,
          reference: `${link.provider}-${p.id}`.slice(0, 100),
          externalId: `${link.provider.toLowerCase()}:${p.id}`,
          bankRef: p.bankRef,
          accountNo: accountKey(p.account) || mine,
          memo: p.memo,
          amount: p.amount,
        });
      } catch (e) {
        // Cùng mã giao dịch mà khác số tiền hoặc nội dung: giữ bản đã ghi, báo lại là chưa nhận
        if (!isAppError(e)) throw e;
        failed += 1;
      }
  }
  await noteGateway(
    link,
    failed
      ? `Có ${failed} giao dịch không đọc được, xem lịch sử webhook trên ${name}`
      : strange !== null
        ? `Đã bỏ qua giao dịch của tài khoản ${strange ? "…" + strange.slice(-4) : "không rõ số"}, không phải tài khoản đã khai ở đây`
        : tested
          ? `Đã nhận tin gửi thử của ${name}, kết nối tốt`
          : null,
  );
  return failed === 0;
}

/** Tin gần nhất của cổng, để chủ quán thấy ở trang cài đặt. Chỉ ghi khi tin đã qua kiểm tra chữ ký. */
export const noteGateway = (link: GatewayLink, lastNote: string | null) =>
  prisma.gatewayLink.updateMany({
    where: { branchId: link.branchId, provider: link.provider },
    data: { lastAt: new Date(), lastNote },
  });

// ───────────────────────────── Đọc yêu cầu, trả lời ─────────────────────────────

const MAX_BYTES = 256 * 1024;

/** Đọc nguyên văn thân yêu cầu, dừng ngay khi quá lớn. Trả null khi quá lớn. */
export async function readBytes(req: Request) {
  if (Number(req.headers.get("content-length")) > MAX_BYTES) return null;
  if (!req.body) return Buffer.alloc(0);
  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return Buffer.concat(parts);
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
}

/** Đọc JSON; không phải JSON thì trả undefined. */
export function parseJson(bytes: Buffer): unknown {
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch {
    return undefined;
  }
}

// Cả hai cổng chỉ coi là đã nhận khi có HTTP 200 và thân là JSON có `success: true`, nên mọi câu trả lời
// theo đúng dạng đó thay cho dạng lỗi chung của phần mềm. Trả "đã nhận" sau khi khoản tiền đã được lưu.
export const reply = (status: number) => Response.json({ success: status === 200 }, { status });
