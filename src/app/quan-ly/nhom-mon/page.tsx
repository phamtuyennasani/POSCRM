import type { Metadata } from "next";
import { oneBranch } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { prisma } from "@/lib/db";
import { listCategories } from "@/modules/menu/categories";
import { listNoteGroups } from "@/modules/menu/options";
import { CategoriesClient } from "./categories-client";

export const metadata: Metadata = { title: "Nhóm món, ghi chú mẫu" };

const intro = "Nhóm nhiều cấp, thứ tự ở đây là thứ tự hiện ở thu ngân";

// Mỗi chi nhánh có nhóm món và ghi chú mẫu riêng, mở ra là chi nhánh chính.
export default function CategoriesPage({ searchParams }: PageProps<"/quan-ly/nhom-mon">) {
  return oneBranch(searchParams, P.MENU, async (u) => {
    const [categories, noteGroups, stations] = await Promise.all([
      listCategories(u.branchId),
      listNoteGroups(u.branchId),
      prisma.station.findMany({
        where: { branchId: u.branchId, deletedAt: null, active: true },
        orderBy: { sortOrder: "asc" },
        select: { id: true, name: true },
      }),
    ]);
    return (
      <CategoriesClient
        intro={intro}
        categories={categories}
        noteGroups={noteGroups}
        stations={stations}
      />
    );
  });
}
