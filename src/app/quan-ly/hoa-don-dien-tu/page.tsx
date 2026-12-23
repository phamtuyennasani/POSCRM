import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BranchScope } from "@/components/admin/branch-scope";
import { branchPage } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { EInvoiceClient } from "./einvoice-client";

export const metadata: Metadata = { title: "Hóa đơn điện tử" };

// Hóa đơn điện tử (2.1.6, 2.1.7, 2.1.9, 2.1.10; KE-HOACH 5.5): theo dõi, xử lý lỗi, phát hành lại,
// thay thế, điều chỉnh, hủy; cài đặt cho người có quyền hệ thống. Mở ra là chi nhánh chính, xem chung mọi nơi được
// (quyết định 151); cài đặt thì luôn là của một chi nhánh.
export default async function EInvoicePage({
  searchParams,
}: PageProps<"/quan-ly/hoa-don-dien-tu">) {
  const { branches, view } = await branchPage(searchParams, "list", P.REPORT);
  const full = branches.filter((b) => b.grants[P.REPORT] === "ALL");
  if (!full.length) redirect("/khong-co-quyen");
  const sp = await searchParams;
  const tab = typeof sp.tab === "string" ? sp.tab : "";
  const systemAt = full.filter((b) => b.grants[P.SYSTEM]).map((b) => b.branchId);
  return (
    <BranchScope view={view}>
      <EInvoiceClient
        systemAt={systemAt}
        correctAt={full.filter((b) => b.grants[P.REFUND]).map((b) => b.branchId)}
        initialStatus={
          tab === "cho-gui"
            ? "waiting"
            : tab === "loi"
              ? "failed"
              : tab === "da-phat-hanh"
                ? "issued"
                : "all"
        }
        initialView={tab === "cai-dat" && systemAt.length ? "settings" : "list"}
      />
    </BranchScope>
  );
}
