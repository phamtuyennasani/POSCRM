import type { Metadata } from "next";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { today } from "@/modules/reports/sales";
import { ReportsClient } from "./reports-client";

export const metadata: Metadata = { title: "Báo cáo" };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

// Báo cáo cuối ngày (1B.5.3) và báo cáo ca (1B.5.2).
export default async function ReportsPage({ searchParams }: PageProps<"/quan-ly/bao-cao">) {
  const me = await pageUserWith(P.REPORT);
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;
  const day = one(sp.ngay);
  const shiftId = one(sp.ca);
  return (
    <ReportsClient
      canDay={me.grants[P.REPORT] === "ALL"}
      today={await today(me.branchId)}
      initial={{
        tab: one(sp.tab) === "ca" || shiftId ? "shift" : "day",
        day: day && DAY.test(day) ? day : null,
        shiftId: shiftId && shiftId.length === 26 ? shiftId : null,
      }}
    />
  );
}
