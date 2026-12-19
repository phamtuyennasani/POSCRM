import Link from "next/link";
import { payPeriod, paidWork } from "@/components/staff/pay-labels";
import { basisLabels } from "@/modules/staff/pay";
import { pageUser } from "@/server/auth";
import { prisma } from "@/lib/db";
import { formatVnd } from "@/lib/format";
import { homePathFor } from "@/modules/auth/home";
import type { Slip } from "@/modules/staff/payroll";
export default async function MySlips() {
  const me = await pageUser();
  const rows = await prisma.payrollItem.findMany({
    where: {
      staff: { branchId: me.branchId, userId: me.userId },
      payroll: { branchId: me.branchId, status: "LOCKED" },
    },
    include: { payroll: true },
    orderBy: { payroll: { start: "desc" } },
    take: 24,
  });
  return (
    <main className="mx-auto max-w-xl space-y-5 px-4 py-8">
      <Link
        className="text-sm font-semibold text-brand-700 print:hidden"
        href={homePathFor(me.grants)}
      >
        ← Quay lại
      </Link>
      <h1 className="text-2xl font-bold">Phiếu lương của tôi</h1>
      <p>
        {me.displayName} · {me.branchName}
      </p>
      {!rows.length && (
        <p className="rounded-xl bg-white p-4">Chưa có phiếu lương đã chốt cho tài khoản này.</p>
      )}
      {rows.map((r) => {
        const s = r.summary as unknown as Slip;
        return (
          <details key={r.id} className="rounded-2xl border border-line bg-white p-5">
            <summary className="cursor-pointer font-semibold">
              {payPeriod(r.payroll)} · {r.paidAt ? "Đã chi" : "Đã chốt"}
            </summary>
            <p className="py-3 text-sm text-subtle">
              {s.name} · {s.title}
              <br />
              {basisLabels[s.basis]} · {paidWork(s)} · Làm thêm {s.overtime} phút
            </p>
            <dl>
              {Object.entries({
                "Lương chính": s.base,
                "Làm thêm": s.overtimePay,
                "Phụ cấp": s.extra,
                "Hoa hồng": s.commission,
                Thưởng: s.bonus,
                "Giảm trừ": -s.deduction,
                "Tiền phạt": -s.fine,
                "Đã ứng": -r.advance,
                "Thực nhận": r.net,
              }).map(([k, v]) => (
                <div
                  key={k}
                  className="flex justify-between border-b border-line py-2 last:font-bold"
                >
                  <dt>{k}</dt>
                  <dd>{formatVnd(v)}</dd>
                </div>
              ))}
            </dl>
          </details>
        );
      })}
    </main>
  );
}
