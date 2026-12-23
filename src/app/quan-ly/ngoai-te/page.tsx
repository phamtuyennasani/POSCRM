import { oneBranch } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { exchangeDesk } from "@/modules/extensions/exchange";
import { Exchange } from "@/components/extensions/exchange";

const intro =
  "Khai báo giá trị 1 đơn vị ngoại tệ theo ngày kinh doanh. Tiền thừa trả bằng đồng Việt Nam.";

// Tỷ giá khai theo ngày kinh doanh của từng chi nhánh, mở ra là chi nhánh chính.
export default function Page({ searchParams }: PageProps<"/quan-ly/ngoai-te">) {
  return oneBranch(searchParams, P.SYSTEM, async (u) => (
    <Exchange intro={intro} {...await exchangeDesk(u.branchId)} />
  ));
}
