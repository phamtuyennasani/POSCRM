import { BranchScope } from "@/components/admin/branch-scope";
import { branchPage } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { shopDesk } from "@/modules/extensions/shop";
import { ShopDesk } from "@/components/extensions/shop";

// Trang đặt món online là thiết lập của một chi nhánh: luôn chọn một chi nhánh.
export default async function Page({ searchParams }: PageProps<"/quan-ly/dat-mon">) {
  const { me, view } = await branchPage(searchParams, "single", P.SYSTEM);
  return (
    <BranchScope view={view}>
      <ShopDesk {...await shopDesk(me.branchId)} />
    </BranchScope>
  );
}
