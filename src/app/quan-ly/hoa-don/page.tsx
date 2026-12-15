import type { Metadata } from "next";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { ShiftsClient } from "./shifts-client";

export const metadata: Metadata = { title: "Hóa đơn và ca" };

// Hóa đơn và ca (1B.4.5): danh sách ca, xem lại, in lại phiếu bàn giao.
// Danh sách hóa đơn làm ở 1B.5.1, cùng trang này.
export default async function InvoicesShiftsPage() {
  const me = await pageUserWith(P.REPORT);
  return <ShiftsClient own={me.grants[P.REPORT] === "OWN"} />;
}
