import { isAppError } from "@/lib/errors";
import { ZodError } from "zod";
import { pageUserWith } from "@/server/auth";
import { branchPage } from "@/server/branch-page";
import { BranchIn, BranchScope } from "@/components/admin/branch-scope";
import { manageBranchAs } from "@/modules/auth/managed-branch";
import { isAdmin, P } from "@/modules/auth/permissions";
import { redirect } from "next/navigation";
import { branchDesk, branchDirectory } from "@/modules/extensions/branches";
import { Branches, BranchPage } from "@/components/extensions/branches";

const TABS = ["so-sanh", "dieu-chuyen", "dong-bo"] as const;

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{
    muc?: string;
    day?: string;
    scope?: string;
    to?: string;
    them?: string;
  }>;
}) {
  const session = await pageUserWith(P.SYSTEM);
  if (!isAdmin(session.roleCode)) redirect("/khong-co-quyen");
  const { muc, day, scope, to, them } = await searchParams;
  // Bộ lọc số liệu và liên kết ở trang Tổng quan chỉ gửi ngày, chi nhánh
  const tab = TABS.find((t) => t === muc) ?? (day || scope || to ? "so-sanh" : null);
  const page = { rows: await branchDirectory(session.userId) };
  if (!tab) return <BranchPage tab="danh-sach" adding={them === "1"} {...page} />;
  // Điều chuyển, đồng bộ là việc làm từ một chi nhánh: chọn nơi đó ở hàng lọc. So sánh thì chuyển nhân viên từ
  // chi nhánh đang chọn ở ô Xem số liệu.
  const picked = tab === "so-sanh" ? null : await branchPage(searchParams, "single", P.SYSTEM);
  const me =
    picked?.me ??
    (scope && scope !== "all" ? await manageBranchAs(session, scope) : null) ??
    session;
  const data = await branchDesk(me, day, scope, to).catch((error) => {
    if (isAppError(error) && error.code === "FORBIDDEN") redirect("/khong-co-quyen");
    if (error instanceof ZodError || (isAppError(error) && error.code === "BAD_REQUEST"))
      redirect("/quan-ly/chi-nhanh?muc=" + tab);
    throw error;
  });
  if (!picked)
    return (
      <BranchPage tab={tab} {...page}>
        <BranchIn branch={me.branchId}>
          <Branches tab={tab} {...data} />
        </BranchIn>
      </BranchPage>
    );
  return (
    <BranchScope view={picked.view}>
      <BranchPage tab={tab} {...page}>
        <Branches tab={tab} {...data} />
      </BranchPage>
    </BranchScope>
  );
}
