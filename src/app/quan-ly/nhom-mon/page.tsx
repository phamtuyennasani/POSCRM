import type { Metadata } from "next";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { prisma } from "@/lib/db";
import { listCategories } from "@/modules/menu/categories";
import { listNoteGroups } from "@/modules/menu/options";
import { CategoriesClient } from "./categories-client";

export const metadata: Metadata = { title: "Nhóm món, ghi chú mẫu" };

export default async function CategoriesPage() {
  const me = await pageUserWith(P.MENU);
  const [categories, noteGroups, stations] = await Promise.all([
    listCategories(me.branchId),
    listNoteGroups(me.branchId),
    prisma.station.findMany({
      where: { branchId: me.branchId, deletedAt: null, active: true },
      orderBy: { sortOrder: "asc" },
      select: { id: true, name: true },
    }),
  ]);
  return <CategoriesClient categories={categories} noteGroups={noteGroups} stations={stations} />;
}
