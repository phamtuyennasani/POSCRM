import { isAppError } from "@/lib/errors";
import { ZodError } from "zod";
import { pageUserWith } from "@/server/auth";
import { isAdmin, P } from "@/modules/auth/permissions";
import { redirect } from "next/navigation";
import { branchDesk } from "@/modules/extensions/branches";
import { Branches } from "@/components/extensions/branches";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ day?: string; scope?: string; to?: string }>;
}) {
  const me = await pageUserWith(P.SYSTEM);
  if (!isAdmin(me.roleCode)) redirect("/khong-co-quyen");
  const { day, scope, to } = await searchParams;
  const data = await branchDesk(me, day, scope, to).catch((error) => {
    if (isAppError(error) && error.code === "FORBIDDEN") redirect("/khong-co-quyen");
    if (error instanceof ZodError || (isAppError(error) && error.code === "BAD_REQUEST"))
      redirect("/quan-ly/chi-nhanh");
    throw error;
  });
  return <Branches {...data} />;
}
