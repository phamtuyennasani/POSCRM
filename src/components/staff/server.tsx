import { P } from "@/modules/auth/permissions";
import { pageUserWith } from "@/server/auth";
import { businessDay } from "@/lib/business-day";
import { getSetting } from "@/modules/settings/settings";
import { addDays } from "@/modules/reports/shared";
import { day } from "@/modules/staff/pay";
import { roster } from "@/modules/staff/service";
import type { Query } from "@/components/inventory/server";
import { RosterView } from "./roster";
import { shopOrigin, zone } from "@/modules/access/zone";

function clockOrigin() {
  const domain = shopOrigin();
  if (domain) return domain;
  const addr = process.env.POS_LAN_URL;
  if (!addr || !URL.canParse(addr)) return "";
  const url = new URL(addr);
  return zone(url.host) === "lan" && url.protocol === "https:" ? url.origin : "";
}
export async function StaffPage({ time, query }: { time: boolean; query: Query }) {
  const u = await pageUserWith(P.SYSTEM);
  const today = businessDay(new Date(), "00:00", await getSetting(u.branchId, "day.timezone"));
  const date = day.safeParse((await query).day).data ?? today;
  const start = time ? date : addDays(date, -((new Date(date).getUTCDay() + 6) % 7));
  return (
    <RosterView
      d={await roster(u.branchId, start, time ? start : addDays(start, 6))}
      time={time}
      today={today}
      origin={clockOrigin()}
    />
  );
}
