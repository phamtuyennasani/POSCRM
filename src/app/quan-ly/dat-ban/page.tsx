import { redirect } from "next/navigation";
import { branchPage } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { schedule } from "@/modules/crm/reservations";
import { BranchScope } from "@/components/admin/branch-scope";
import { Bookings } from "@/components/crm/bookings";
import { businessDay } from "@/lib/business-day";
export const metadata = { title: "Đặt bàn" };
// Lịch xếp theo bàn nên luôn là của một chi nhánh, mở ra là chi nhánh chính. Lịch hẹn của mọi nơi xem ở So sánh số liệu.
export default async function Page({ searchParams }: PageProps<"/quan-ly/dat-ban">) {
  const { me, view } = await branchPage(searchParams, "single");
  if (!me.grants[P.CUSTOMER] && !me.grants[P.PAYMENT]) redirect("/khong-co-quyen");
  return (
    <BranchScope view={view}>
      <Bookings
        data={await schedule(me.branchId)}
        today={businessDay(new Date(), "00:00")}
        canPay={!!me.grants[P.PAYMENT]}
        canOrder={!!me.grants[P.ORDER]}
      />
    </BranchScope>
  );
}
