import type { Metadata } from "next";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { loadMenuAdmin } from "@/components/menu/load";
import { ComboClient } from "./combo-client";

export const metadata: Metadata = { title: "Combo" };

export default async function ComboPage() {
  const me = await pageUserWith(P.MENU);
  return <ComboClient {...await loadMenuAdmin(me.branchId)} />;
}
