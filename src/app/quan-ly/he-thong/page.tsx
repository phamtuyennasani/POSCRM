import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BranchScope } from "@/components/admin/branch-scope";
import { branchPage } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { shopOrigin } from "@/modules/access/zone";
import { today } from "@/modules/reports/sales";
import { SystemClient } from "./system-client";

export const metadata: Metadata = { title: "Hàng đợi, sao lưu" };

// Hàng đợi, sao lưu (0.5, 0.7, 1B.7.1), duyệt máy và thử kết nối (8A.3, 0.7), xuất toàn bộ dữ liệu (1B.6.3).
// Xem tất cả chi nhánh: hàng đợi gộp việc của mọi nơi, sao lưu là một vì chung máy chủ.
export default async function SystemPage({ searchParams }: PageProps<"/quan-ly/he-thong">) {
  const { me, branches, view } = await branchPage(searchParams, "list");
  const canSystem = branches.some((b) => b.grants[P.SYSTEM]);
  const canExport = branches.some((b) => b.grants[P.EXPORT]);
  if (!canSystem && !canExport) redirect("/khong-co-quyen");
  const tab = (await searchParams).tab;
  return (
    <BranchScope view={view}>
      <SystemClient
        canSystem={canSystem}
        canExport={canExport}
        deviceApproval={shopOrigin() !== null}
        today={await today(me.branchId)}
        tab={typeof tab === "string" ? tab : undefined}
      />
    </BranchScope>
  );
}
