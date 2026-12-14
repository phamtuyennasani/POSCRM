import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { LogoMark } from "@/components/ui/logo";
import Link from "next/link";

export default async function KitchenPage() {
  const me = await pageUserWith(P.KITCHEN);
  return (
    <main className="flex min-h-screen items-center justify-center bg-brand-950 p-6 text-white">
      <div className="max-w-lg text-center">
        <div className="flex justify-center">
          <LogoMark size={48} />
        </div>
        <h1 className="mt-4 text-2xl font-bold">Màn hình bếp</h1>
        <p className="mt-2 text-white/80">
          Chào {me.displayName}. Màn hình bếp tức thời làm ở Giai đoạn 2. Trong lúc chờ, phiếu bếp
          in ra máy in của từng khu.
        </p>
        <Link
          href="/dang-nhap"
          className="mt-6 inline-flex h-11 items-center rounded-[12px] bg-white px-5 font-semibold text-brand-950"
        >
          Đổi người dùng
        </Link>
      </div>
    </main>
  );
}
