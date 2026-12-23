import type { Metadata } from "next";
import { oneBranch } from "@/server/branch-page";
import { P } from "@/modules/auth/permissions";
import { loadMenuAdmin } from "@/components/menu/load";
import { ComboClient } from "./combo-client";

export const metadata: Metadata = { title: "Combo" };

const intro =
  "Combo cố định (món và số lượng sẵn) hoặc combo khách tự chọn món trong từng nhóm. Dòng combo mang giá, món con giá 0.";

// Combo ghép từ món của chính chi nhánh đó, mở ra là chi nhánh chính.
export default function ComboPage({ searchParams }: PageProps<"/quan-ly/combo">) {
  return oneBranch(searchParams, P.MENU, async (u) => (
    <ComboClient intro={intro} {...await loadMenuAdmin(u.branchId)} />
  ));
}
