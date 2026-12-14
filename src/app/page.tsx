import { redirect } from "next/navigation";
import { pageUser } from "@/server/auth";
import { homePathFor } from "@/modules/auth/home";

export default async function Home() {
  const user = await pageUser();
  redirect(homePathFor(user.grants));
}
