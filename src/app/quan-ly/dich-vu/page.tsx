import { oneBranch } from "@/server/branch-page";
import { P, hasFull } from "@/modules/auth/permissions";
import { serviceDesk } from "@/modules/extensions/service";
import { ServiceDesk } from "@/components/extensions/service";

const intro = "Mỗi phiên giữ nguyên giá và giới hạn từ lúc bán.";

// Dịch vụ tính giờ, vé buffet là món trong thực đơn của từng chi nhánh, mở ra là chi nhánh chính.
export default function Page({ searchParams }: PageProps<"/quan-ly/dich-vu">) {
  return oneBranch(searchParams, P.MENU, async (u) => (
    <ServiceDesk intro={intro} {...await serviceDesk(u.branchId, hasFull(u.grants, P.REPORT))} />
  ));
}
