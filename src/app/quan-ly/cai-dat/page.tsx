import type { Metadata } from "next";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { getSettings } from "@/modules/settings/settings";
import { SettingsClient } from "./settings-client";

export const metadata: Metadata = { title: "Cài đặt chung" };

export default async function SettingsPage({ searchParams }: PageProps<"/quan-ly/cai-dat">) {
  const me = await pageUserWith(P.SYSTEM);
  const { tab } = await searchParams;
  return (
    <SettingsClient
      initial={await getSettings(me.branchId)}
      initialTab={tab === "bao-cao" ? "reports" : tab === "goi-mon" ? "ordering" : "store"}
    />
  );
}
