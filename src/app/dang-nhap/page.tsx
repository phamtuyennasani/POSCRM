import type { Metadata } from "next";
import { cookies } from "next/headers";
import { findLockedDuty } from "@/modules/auth/session";
import { LOCK_COOKIE } from "@/modules/auth/screen-lock";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { defaultBranch } from "@/modules/auth/login";
import { qrAttendanceEnabled } from "@/modules/staff/clock-config";
import { LoginScreen } from "./login-screen";

export const metadata: Metadata = { title: "Đăng nhập" };

export default async function LoginPage({ searchParams }: PageProps<"/dang-nhap">) {
  const params = await searchParams;
  // Một thẻ khác có thể nhận 401 trước sự kiện đổi phiên. Màn khóa tự xác minh cookie.
  // Máy chưa duyệt không được mở màn khóa, để nguyên ở đây kẻo hai trang chuyển qua lại mãi.
  const lock = params["may-la"] === "1" ? undefined : (await cookies()).get(LOCK_COOKIE)?.value;
  if (
    params.khoa === "1" ||
    (params["het-phien"] === "1" && lock) ||
    (lock && (await findLockedDuty(lock)))
  )
    redirect("/khoa-man-hinh");
  const [branch, count] = await Promise.all([
    defaultBranch(),
    prisma.branch.count({ where: { active: true, deletedAt: null } }),
  ]);
  return (
    <LoginScreen
      branch={branch.name}
      multiple={count > 1}
      attendance={qrAttendanceEnabled()}
      expired={params["het-phien"] === "1"}
    />
  );
}
