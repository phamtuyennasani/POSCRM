import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import {
  assertPhoneQuery,
  createCustomer,
  customerSchema,
  searchCustomers,
} from "@/modules/payments/customers";

// Tìm khách theo số điện thoại hoặc tên, thêm khách mới ngay ở quầy (1B.3.8)
export const GET = api({ anyOf: [P.ORDER, P.CUSTOMER, P.PAYMENT] }, async ({ req, actor }) => {
  const q = new URL(req.url).searchParams.get("q") ?? "";
  assertPhoneQuery(q);
  return { customers: await searchCustomers(actor.branchId, q) };
});

export const POST = api({ anyOf: [P.ORDER, P.CUSTOMER, P.PAYMENT] }, async ({ req, actor }) => ({
  customer: await createCustomer(actor, await readJson(req, customerSchema)),
}));
