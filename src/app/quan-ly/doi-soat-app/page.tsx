import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BranchScope } from "@/components/admin/branch-scope";
import { branchPage } from "@/server/branch-page";
import { hasFull, P } from "@/modules/auth/permissions";
import { ReconClient } from "./recon-client";

export const metadata: Metadata = { title: "Đối soát app" };

// Đối soát app giao đồ ăn (2.7.4, KE-HOACH 5.4 "Quy tắc đơn từ app giao đồ ăn"): phải nhận từng app theo
// kỳ, từng đơn, đánh dấu đã nhận. Phần "Quán tự giao" của bộ giao diện không làm (quyết định 85).
// Mở ra là chi nhánh chính; chọn "Tất cả chi nhánh" thì cộng theo từng app (quyết định 151, 152).
export default async function ReconPage({ searchParams }: PageProps<"/quan-ly/doi-soat-app">) {
  const { branches, view } = await branchPage(searchParams, "list", P.REPORT);
  const full = branches.filter((b) => hasFull(b.grants, P.REPORT));
  if (!full.length) redirect("/khong-co-quyen");
  return (
    <BranchScope view={view}>
      <ReconClient canEditChannels={full.some((b) => !!b.grants[P.MENU])} />
    </BranchScope>
  );
}
