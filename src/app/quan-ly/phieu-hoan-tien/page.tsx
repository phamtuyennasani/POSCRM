import type { Metadata } from "next";
import { BranchScope } from "@/components/admin/branch-scope";
import { branchPage } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { RefundsClient } from "./refunds-client";

export const metadata: Metadata = { title: "Phiếu hoàn tiền" };

// Phiếu hoàn tiền (2.2.5, KE-HOACH 5.4 "Quy tắc hoàn tiền"): danh sách theo kỳ, tổng tiền hoàn,
// tỷ lệ trên doanh thu, hóa đơn điện tử đi kèm; in lại; xuất Excel. Lập phiếu ở chi tiết hóa đơn.
// Mở ra là phiếu của mọi chi nhánh; lọc một nơi thì chỉ còn nơi đó (quyết định 146).
export default async function RefundsPage({ searchParams }: PageProps<"/quan-ly/phieu-hoan-tien">) {
  const { branches, view } = await branchPage(searchParams, "list", P.REPORT);
  return (
    <BranchScope view={view}>
      <RefundsClient
        own={branches.every((b) => b.grants[P.REPORT] === "OWN")}
        reprintAt={branches
          .filter((b) => b.grants[P.PAYMENT] || b.grants[P.REFUND])
          .map((b) => b.branchId)}
      />
    </BranchScope>
  );
}
