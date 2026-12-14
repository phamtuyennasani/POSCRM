import type { Metadata } from "next";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { SystemClient } from "./system-client";

export const metadata: Metadata = { title: "Hàng đợi, sao lưu" };

export default async function SystemPage() {
  await pageUserWith(P.SYSTEM);
  return <SystemClient />;
}
