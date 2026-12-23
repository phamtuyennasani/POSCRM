import { BranchScope } from "@/components/admin/branch-scope";
import { branchPage } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { labelDesk } from "@/modules/extensions/labels";
import { Labels } from "@/components/extensions/labels";

// Mẫu tem và khổ giấy là thiết lập của một chi nhánh, bản in thử lấy món của nơi đó: luôn chọn một chi nhánh.
export default async function Page({ searchParams }: PageProps<"/quan-ly/tem-can">) {
  const { me, view } = await branchPage(searchParams, "single", P.MENU);
  return (
    <BranchScope view={view}>
      <Labels {...await labelDesk(me.branchId)} />
    </BranchScope>
  );
}
