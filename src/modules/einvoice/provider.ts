// Lớp kết nối hóa đơn điện tử chung (0.10.1). Mỗi nhà cung cấp viết một bộ kết nối riêng;
// đổi nhà cung cấp không ảnh hưởng phần bán hàng (KE-HOACH mục 5.5).

export interface EInvoiceLine {
  name: string;
  unit: string;
  quantity: number; // số lượng thật (có thể lẻ)
  unitPrice: number; // VND
  amount: number; // VND, trước thuế nếu khấu trừ
  vatRate: number | null; // 10, 8, 5, 0 hoặc null (không chịu thuế)
  vatAmount: number;
}

export interface EInvoiceInput {
  invoiceId: string; // mã nội bộ, dùng làm mã chống trùng phía nhà cung cấp
  orderCode: string;
  issuedAt: string; // thời điểm lập (ISO)
  seller: { name: string; taxCode: string; address: string };
  buyer: { name?: string; taxCode?: string; address?: string; email?: string } | null;
  lines: EInvoiceLine[];
  totalBeforeTax: number;
  totalTax: number;
  total: number;
  paymentMethod: string;
}

export interface EInvoiceIssued {
  providerInvoiceId: string;
  lookupCode: string; // mã tra cứu in trên hóa đơn
  taxAuthorityCode: string | null; // mã cơ quan thuế
  lookupUrl: string | null;
}

export type EInvoiceStatus = "issued" | "pending" | "rejected" | "cancelled";

/** Lỗi do dữ liệu hóa đơn sai: không thử lại, cần người sửa. */
export class EInvoiceDataError extends Error {}

export interface EInvoiceProvider {
  readonly name: string;
  issue(input: EInvoiceInput): Promise<EInvoiceIssued>;
  status(providerInvoiceId: string): Promise<EInvoiceStatus>;
  cancel(providerInvoiceId: string, reason: string): Promise<void>;
  adjust(providerInvoiceId: string, input: EInvoiceInput, reason: string): Promise<EInvoiceIssued>;
}
