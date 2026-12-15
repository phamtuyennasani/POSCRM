import type { Metadata } from "next";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { RefundsClient } from "./refunds-client";

export const metadata: Metadata = { title: "Phiếu hoàn tiền" };

// Phiếu hoàn tiền (2.2.5, KE-HOACH 5.4 "Quy tắc hoàn tiền"): danh sách theo kỳ, tổng tiền hoàn,
// tỷ lệ trên doanh thu, hóa đơn điện tử đi kèm; in lại; xuất Excel. Lập phiếu ở chi tiết hóa đơn.
export default async function RefundsPage() {
  const me = await pageUserWith(P.REPORT);
  return (
    <RefundsClient
      own={me.grants[P.REPORT] === "OWN"}
      canReprint={!!me.grants[P.PAYMENT] || !!me.grants[P.REFUND]}
    />
  );
}
