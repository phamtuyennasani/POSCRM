import { z } from "zod";
import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { lookupTaxCode } from "@/modules/einvoice/service";

// Tra cứu tên, địa chỉ theo mã số thuế qua nhà cung cấp hóa đơn điện tử (2.1.8).
const codeSchema = z
  .string()
  .trim()
  .regex(
    /^(\d{10}(-\d{3})?|\d{12})$/,
    "Mã số thuế gồm 10 chữ số (chi nhánh thêm -XXX) hoặc 12 chữ số",
  );

export const GET = api({ anyOf: [P.PAYMENT, P.REPORT] }, async ({ req, user }) => {
  const code = codeSchema.parse(new URL(req.url).searchParams.get("code") ?? "");
  return lookupTaxCode(user.branchId, code);
});
