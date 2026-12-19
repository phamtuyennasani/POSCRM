import { redirect } from "next/navigation";
import { pageUserWith } from "@/server/auth";
import { P, hasFull } from "@/modules/auth/permissions";
import { messageView } from "@/modules/messages/service";
import { Messages } from "@/components/guest/messages";
export default async function Page() {
  const user = await pageUserWith(P.SYSTEM);
  if (!hasFull(user.grants, P.CUSTOMER) || !hasFull(user.grants, P.REPORT))
    redirect("/khong-co-quyen");
  return <Messages d={await messageView(user.branchId)} />;
}
