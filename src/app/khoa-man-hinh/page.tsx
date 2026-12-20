import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { lockedScreen, LOCK_COOKIE } from "@/modules/auth/screen-lock";
import { LockScreen } from "./lock-screen";

export const metadata = { title: "Màn hình đã khóa" };
export default async function LockPage() {
  const data = await lockedScreen((await cookies()).get(LOCK_COOKIE)?.value);
  if (!data) redirect("/dang-nhap");
  return <LockScreen data={data} />;
}
