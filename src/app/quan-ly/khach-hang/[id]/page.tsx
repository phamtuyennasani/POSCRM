import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { prisma } from "@/lib/db";
import { notFound } from "next/navigation";
import { detail, policy } from "@/modules/crm/profiles";
import { CustomerDetail } from "@/components/crm/customers";
export const metadata = { title: "Chi tiết khách" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { branchId } = await pageUserWith(P.CUSTOMER);
  const { id } = await params;
  if (!(await prisma.customer.findFirst({ where: { id, branchId, deletedAt: null } }))) notFound();
  return (
    <CustomerDetail
      data={await detail(branchId, id)}
      groups={await prisma.customerGroup.findMany({ where: { branchId } })}
      value={(await policy(prisma, branchId)).redeemValue}
    />
  );
}
