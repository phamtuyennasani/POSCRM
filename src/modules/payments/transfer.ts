import "server-only";
import { prisma, type Tx } from "@/lib/db";
import { memoLead, type Gateway } from "./gateway-names";
import { qrLink } from "./gateways";
import { bankConfigOf, type BankConfig } from "./methods";
import { memoPrefix } from "./memo";

type Db = Tx | typeof prisma;

export interface TransferTarget {
  bank: BankConfig;
  prefix: string; // phần đứng trước mã đơn trong nội dung; để trống khi không dùng cổng báo tiền về
  watched: boolean; // có cổng báo khi tiền về
  auto: boolean; // tiền về khớp đủ thì máy tự ghi thu
}

/**
 * Tài khoản và cách ghi nội dung cho mã QR chuyển khoản của chi nhánh. Có cổng báo tiền về đang bật thì
 * dùng tài khoản đã nối với cổng đó; tắt hết thì trở về đúng mã VietQR như trước (1B.3.5).
 */
export async function transferTarget(
  branchId: string,
  db: Db = prisma,
): Promise<TransferTarget | null> {
  const [method, links] = await Promise.all([
    db.paymentMethod.findFirst({ where: { branchId, kind: "BANK", active: true } }),
    db.gatewayLink.findMany({
      where: { branchId, enabled: true },
      include: { branch: { select: { code: true } } },
      orderBy: { provider: "asc" },
    }),
  ]);
  if (!method) return null;
  const link = qrLink(links);
  if (link) {
    const { bankBin, bankName, accountNo, accountName } = link;
    // Cổng kia cùng theo dõi tài khoản này thì nội dung phải đủ chữ cho cả cổng kia nhận được
    const lead = links
      .filter((l) => l.bankBin === bankBin && l.accountNo === accountNo)
      .map((l) => memoLead(l.provider as Gateway, bankBin))
      .find(Boolean);
    return {
      bank: { bankBin, bankName, accountNo, accountName },
      prefix: (lead ?? "") + memoPrefix(link.branch.code),
      watched: true,
      auto: link.autoPay,
    };
  }
  const bank = bankConfigOf(method.config);
  return bank && { bank, prefix: "", watched: false, auto: false };
}
