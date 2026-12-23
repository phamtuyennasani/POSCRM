import { BranchScope } from "@/components/admin/branch-scope";
import { branchPage } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { redirect } from "next/navigation";
import { assistantDesk } from "@/modules/extensions/assistant";
import { Assistant } from "@/components/extensions/assistant";

// Trợ lý số liệu ghi lại từng lượt hỏi và có lịch báo cáo, hạn mức riêng cho mỗi chi nhánh, nên luôn làm việc với
// một chi nhánh: bộ lọc không có "Tất cả chi nhánh".
export default async function Page({ searchParams }: PageProps<"/quan-ly/tro-ly">) {
  const { me, view } = await branchPage(searchParams, "single", P.REPORT);
  if (me.roleCode !== "OWNER") redirect("/khong-co-quyen");
  return (
    <BranchScope view={view}>
      <Assistant {...await assistantDesk(me)} />
    </BranchScope>
  );
}
