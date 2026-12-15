import { z } from "zod";

// Thông tin xuất hóa đơn công ty (1B.3.9): nhập ở màn thanh toán, sửa ở màn xử lý lỗi (2.1.7).
export const buyerSchema = z.object({
  taxCode: z
    .string()
    .trim()
    .regex(
      /^(\d{10}(-\d{3})?|\d{12})$/,
      "Mã số thuế gồm 10 chữ số (chi nhánh thêm -XXX) hoặc 12 chữ số",
    ),
  company: z.string().trim().min(1, "Chưa nhập tên đơn vị").max(255),
  address: z.string().trim().max(255).default(""),
  email: z.union([z.literal(""), z.email("Email nhận hóa đơn không hợp lệ").max(191)]).default(""),
  buyerName: z.string().trim().max(191).default(""),
});
export type Buyer = z.infer<typeof buyerSchema>;
