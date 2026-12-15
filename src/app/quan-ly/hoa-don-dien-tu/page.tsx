import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { EInvoiceClient } from "./einvoice-client";

export const metadata: Metadata = { title: "Hóa đơn điện tử" };

// Hóa đơn điện tử (2.1.6, 2.1.7, 2.1.9, 2.1.10; KE-HOACH 5.5): theo dõi, xử lý lỗi, phát hành lại,
// thay thế, điều chỉnh, hủy; cài đặt cho người có quyền hệ thống.
export default async function EInvoicePage({
  searchParams,
}: PageProps<"/quan-ly/hoa-don-dien-tu">) {
  const me = await pageUserWith(P.REPORT);
  if (me.grants[P.REPORT] !== "ALL") redirect("/khong-co-quyen");
  const sp = await searchParams;
  const tab = typeof sp.tab === "string" ? sp.tab : "";
  return (
    <EInvoiceClient
      canSystem={!!me.grants[P.SYSTEM]}
      canCorrect={!!me.grants[P.REFUND]}
      initialStatus={
        tab === "cho-gui"
          ? "waiting"
          : tab === "loi"
            ? "failed"
            : tab === "da-phat-hanh"
              ? "issued"
              : "all"
      }
      initialView={tab === "cai-dat" && me.grants[P.SYSTEM] ? "settings" : "list"}
    />
  );
}
