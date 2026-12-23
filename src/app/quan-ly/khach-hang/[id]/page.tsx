import { pageUser } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { prisma } from "@/lib/db";
import { notFound, redirect } from "next/navigation";
import { manageBranchAs } from "@/modules/auth/managed-branch";
import { ownedBranches } from "@/modules/extensions/branches";
import { detail, policy } from "@/modules/crm/profiles";
import { BranchScope } from "@/components/admin/branch-scope";
import { CustomerDetail } from "@/components/crm/customers";
export const metadata = { title: "Chi tiết khách" };
export default async function Page({ params }: PageProps<"/quan-ly/khach-hang/[id]">) {
  const session = await pageUser();
  const { id } = await params;
  // Hồ sơ thuộc chi nhánh nào thì xem và sửa ở chi nhánh đó, miễn là người xem làm chủ nơi ấy
  const row = await prisma.customer.findFirst({
    where: { id, deletedAt: null },
    select: { branchId: true },
  });
  const place = (await ownedBranches(session.userId)).find((b) => b.id === row?.branchId);
  if (!place) notFound();
  const me = await manageBranchAs(session, place.id);
  if (!me?.grants[P.CUSTOMER]) redirect("/khong-co-quyen");
  const { branchId } = me;
  return (
    // Phạm vi chỉ có đúng chi nhánh của hồ sơ: mọi lệnh gửi về đó, và trang chi tiết không hiện hàng lọc
    <BranchScope view={{ options: [place], selected: branchId, total: false }}>
      <CustomerDetail
        data={await detail(branchId, id)}
        branchName={place.name}
        groups={await prisma.customerGroup.findMany({ where: { branchId } })}
        value={(await policy(prisma, branchId)).redeemValue}
      />
    </BranchScope>
  );
}
