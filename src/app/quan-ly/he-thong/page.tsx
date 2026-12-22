import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { pageUser } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { shopOrigin } from "@/modules/access/zone";
import { today } from "@/modules/reports/sales";
import { SystemClient } from "./system-client";

export const metadata: Metadata = { title: "Hàng đợi, sao lưu" };

// Hàng đợi, sao lưu (0.5, 0.7, 1B.7.1), duyệt máy và thử kết nối (8A.3, 0.7), xuất toàn bộ dữ liệu (1B.6.3).
export default async function SystemPage({ searchParams }: PageProps<"/quan-ly/he-thong">) {
  const me = await pageUser();
  const canSystem = !!me.grants[P.SYSTEM];
  const canExport = !!me.grants[P.EXPORT];
  if (!canSystem && !canExport) redirect("/khong-co-quyen");
  const tab = (await searchParams).tab;
  return (
    <SystemClient
      canSystem={canSystem}
      canExport={canExport}
      deviceApproval={shopOrigin() !== null}
      today={await today(me.branchId)}
      initialTab={
        tab === "xuat" && canExport
          ? "export"
          : !canSystem
            ? "export"
            : tab === "sao-luu"
              ? "backup"
              : tab === "ket-noi"
                ? "live"
                : "queue"
      }
    />
  );
}
