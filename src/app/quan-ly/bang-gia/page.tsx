import type { Metadata } from "next";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { priceListPage } from "@/modules/price-lists/price-lists";
import { PriceListsClient } from "./price-lists-client";

export const metadata: Metadata = { title: "Kênh bán, bảng giá" };

export default async function PriceListsPage() {
  const me = await pageUserWith(P.MENU);
  return <PriceListsClient initial={await priceListPage(me.branchId)} />;
}
