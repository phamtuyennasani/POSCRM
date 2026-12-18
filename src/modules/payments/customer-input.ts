import { z } from "zod";
/** Số điện thoại chỉ giữ chữ số, đổi đầu +84 thành 0: "+84 903 456 789" → "0903456789". */
export function normalizePhone(raw: string): string {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("84") && d.length >= 11) d = `0${d.slice(2)}`;
  return d;
}

export const customerSchema = z.object({
  name: z.string().trim().min(1, "Chưa nhập tên khách").max(191),
  phone: z
    .string()
    .transform(normalizePhone)
    .refine((v) => /^0\d{9,10}$/.test(v), "Số điện thoại gồm 10 hoặc 11 chữ số, bắt đầu bằng 0"),
  note: z.string().trim().max(255).optional().nullable(),
});
