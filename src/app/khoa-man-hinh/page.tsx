import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { lockedScreen, LOCK_COOKIE } from "@/modules/auth/screen-lock";
import { zone } from "@/modules/access/zone";
import { approvedDevice, DEVICE_KEY_COOKIE } from "@/modules/auth/devices";
import { LockScreen } from "./lock-screen";

export const metadata = { title: "Màn hình đã khóa" };
export default async function LockPage() {
  const jar = await cookies();
  // Máy vừa bị thu hồi không được xem tên nhân viên trên màn khóa nữa (8A.4).
  const allowed =
    zone((await headers()).get("host") ?? "") !== "staff" ||
    (await approvedDevice(jar.get(DEVICE_KEY_COOKIE)?.value));
  const data = allowed ? await lockedScreen(jar.get(LOCK_COOKIE)?.value) : null;
  if (!data) redirect(allowed ? "/dang-nhap" : "/dang-nhap?may-la=1");
  return <LockScreen data={data} />;
}
