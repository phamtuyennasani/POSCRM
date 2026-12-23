import type { Metadata } from "next";
import { BranchScope } from "@/components/admin/branch-scope";
import { branchPage } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { ImportClient } from "./import-client";

export const metadata: Metadata = { title: "Nhập thực đơn từ Excel" };

// Mỗi lần nhập là nhập vào thực đơn của một chi nhánh: luôn chọn một chi nhánh.
export default async function ImportPage({ searchParams }: PageProps<"/quan-ly/nhap-thuc-don">) {
  const { view } = await branchPage(searchParams, "single", P.MENU);
  return (
    <BranchScope view={view}>
      <ImportClient />
    </BranchScope>
  );
}
