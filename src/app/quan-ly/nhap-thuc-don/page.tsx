import type { Metadata } from "next";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { ImportClient } from "./import-client";

export const metadata: Metadata = { title: "Nhập thực đơn từ Excel" };

export default async function ImportPage() {
  await pageUserWith(P.MENU);
  return <ImportClient />;
}
