import { redirect } from "next/navigation";
import { BranchScope } from "@/components/admin/branch-scope";
import { branchPage } from "@/server/branch-page";
import { P, hasFull } from "@/modules/auth/permissions";
import { messageView } from "@/modules/messages/service";
import { Messages } from "@/components/guest/messages";

// Mẫu tin, nhóm khách và lịch sử gửi là của riêng từng chi nhánh: luôn chọn một nơi, không xem gộp.
export default async function Page({ searchParams }: PageProps<"/quan-ly/tin-nhan">) {
  const { me, view } = await branchPage(searchParams, "single", P.SYSTEM);
  if (!hasFull(me.grants, P.CUSTOMER) || !hasFull(me.grants, P.REPORT)) redirect("/khong-co-quyen");
  return (
    <BranchScope view={view}>
      <Messages d={await messageView(me.branchId)} />
    </BranchScope>
  );
}
