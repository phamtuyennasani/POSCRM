import type { Metadata } from "next";
import { oneBranch } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { priceListPage } from "@/modules/price-lists/price-lists";
import { PriceListsClient } from "./price-lists-client";

export const metadata: Metadata = { title: "Kênh bán, bảng giá" };

const intro =
  "Giá theo khung giờ, khu vực hoặc kênh. Đúng một bảng khớp thì thu ngân tự áp; món không có giá riêng bán theo giá niêm yết.";

// Bảng giá và kênh bán khai riêng cho từng chi nhánh, mở ra là chi nhánh chính.
export default function PriceListsPage({ searchParams }: PageProps<"/quan-ly/bang-gia">) {
  return oneBranch(searchParams, P.MENU, async (u) => (
    <PriceListsClient intro={intro} initial={await priceListPage(u.branchId)} />
  ));
}
