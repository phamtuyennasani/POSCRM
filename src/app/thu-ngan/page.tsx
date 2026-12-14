import { pageUser } from "@/server/auth";
import Link from "next/link";

export default async function PosPage() {
  const me = await pageUser();
  return (
    <main className="p-10">
      <h1 className="text-2xl font-bold">Thu ngân</h1>
      <p className="mt-2">Xin chào {me.displayName}. Màn thu ngân đang được dựng (Giai đoạn 1).</p>
      <Link className="mt-4 inline-block font-semibold text-brand-700" href="/quan-ly">
        Mở trang quản lý
      </Link>
    </main>
  );
}
