import Link from "next/link";
import { LogoMark } from "@/components/ui/logo";

export default function NoAccess() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="max-w-md rounded-[18px] border border-line bg-white p-8 text-center">
        <div className="flex justify-center">
          <LogoMark dark size={44} />
        </div>
        <h1 className="mt-4 text-xl font-bold">Bạn chưa có quyền vào trang này</h1>
        <p className="mt-2 text-sm text-subtle">
          Nhờ chủ quán cấp quyền ở trang Vai trò, quyền, hoặc đăng nhập bằng tài khoản khác.
        </p>
        <Link
          href="/dang-nhap"
          className="mt-5 inline-flex h-11 items-center rounded-[12px] bg-brand-950 px-5 font-semibold text-white"
        >
          Đổi người dùng
        </Link>
      </div>
    </main>
  );
}
