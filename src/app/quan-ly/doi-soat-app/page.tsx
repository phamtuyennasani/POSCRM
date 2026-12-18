import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { pageUserWith } from "@/server/auth";
import { hasFull, P } from "@/modules/auth/permissions";
import { ReconClient } from "./recon-client";

export const metadata: Metadata = { title: "Đối soát app" };

// Đối soát app giao đồ ăn (2.7.4, KE-HOACH 5.4 "Quy tắc đơn từ app giao đồ ăn"): phải nhận từng app theo
// kỳ, từng đơn, đánh dấu đã nhận. Phần "Quán tự giao" của bộ giao diện không làm (quyết định 85).
export default async function ReconPage() {
  const me = await pageUserWith(P.REPORT);
  if (!hasFull(me.grants, P.REPORT)) redirect("/khong-co-quyen");
  return <ReconClient canEditChannels={!!me.grants[P.MENU]} />;
}
