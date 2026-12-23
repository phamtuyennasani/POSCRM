import { oneBranch } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { translations } from "@/modules/extensions/translations";
import { Translations } from "@/components/extensions/translations";

const intro = "Khách chọn ngôn ngữ trên thực đơn QR. Bếp luôn nhận tên tiếng Việt.";

// Bản dịch đi theo thực đơn của từng chi nhánh, mở ra là chi nhánh chính.
export default function Page({ searchParams }: PageProps<"/quan-ly/ban-dich">) {
  return oneBranch(searchParams, P.MENU, async (u) => (
    <Translations intro={intro} {...await translations(u.branchId)} />
  ));
}
