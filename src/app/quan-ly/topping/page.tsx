import type { Metadata } from "next";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { listCategories } from "@/modules/menu/categories";
import { listModifierGroups } from "@/modules/menu/options";
import { ModifiersClient } from "./modifiers-client";

export const metadata: Metadata = { title: "Topping, lựa chọn" };

export default async function ModifiersPage() {
  const me = await pageUserWith(P.MENU);
  const [groups, categories] = await Promise.all([
    listModifierGroups(me.branchId),
    listCategories(me.branchId),
  ]);
  return <ModifiersClient groups={groups} categories={categories} />;
}
