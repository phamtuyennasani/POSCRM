import type { Metadata } from "next";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { loadMenuAdmin } from "@/components/menu/load";
import { MenuClient } from "./menu-client";

export const metadata: Metadata = { title: "Món" };

export default async function MenuPage() {
  const me = await pageUserWith(P.MENU);
  return <MenuClient {...await loadMenuAdmin(me.branchId)} />;
}
