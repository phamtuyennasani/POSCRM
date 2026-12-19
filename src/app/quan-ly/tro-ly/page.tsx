import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { redirect } from "next/navigation";
import { assistantDesk } from "@/modules/extensions/assistant";
import { Assistant } from "@/components/extensions/assistant";
export default async function Page() {
  const u = await pageUserWith(P.REPORT);
  if (u.roleCode !== "OWNER") redirect("/khong-co-quyen");
  return <Assistant {...await assistantDesk(u)} />;
}
