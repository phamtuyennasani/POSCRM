import { redirect } from "next/navigation";
import { pageUser } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { schedule } from "@/modules/crm/reservations";
import { Bookings } from "@/components/crm/bookings";
import { businessDay } from "@/lib/business-day";
export const metadata = { title: "Đặt bàn" };
export default async function Page() {
  const me = await pageUser();
  if (!me.grants[P.CUSTOMER] && !me.grants[P.PAYMENT]) redirect("/khong-co-quyen");
  return (
    <Bookings
      data={await schedule(me.branchId)}
      today={businessDay(new Date(), "00:00")}
      canPay={!!me.grants[P.PAYMENT]}
      canOrder={!!me.grants[P.ORDER]}
    />
  );
}
