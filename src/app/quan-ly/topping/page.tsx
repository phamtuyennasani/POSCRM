import type { Metadata } from "next";
import { oneBranch } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { listCategories } from "@/modules/menu/categories";
import { listModifierGroups } from "@/modules/menu/options";
import { ModifiersClient } from "./modifiers-client";

export const metadata: Metadata = { title: "Topping, lựa chọn" };

const intro =
  "Ví dụ: Thêm (trứng +5.000đ), Mức đá (ít đá, không đá), Cỡ nước lẩu. Gắn vào nhóm món ở đây hoặc vào từng món ở trang Món.";

// Topping gắn vào món và nhóm món của từng chi nhánh, mở ra là chi nhánh chính.
export default function ModifiersPage({ searchParams }: PageProps<"/quan-ly/topping">) {
  return oneBranch(searchParams, P.MENU, async (u) => {
    const [groups, categories] = await Promise.all([
      listModifierGroups(u.branchId),
      listCategories(u.branchId),
    ]);
    return <ModifiersClient intro={intro} groups={groups} categories={categories} />;
  });
}
