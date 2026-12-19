import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { redirect } from "next/navigation";
import { branchDesk } from "@/modules/extensions/branches";
import { Branches } from "@/components/extensions/branches";
export default async function Page({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const me = await pageUserWith(P.SYSTEM);
  if (me.roleCode !== "OWNER") redirect("/khong-co-quyen");
  return <Branches {...await branchDesk(me, (await searchParams).day)} />;
}
