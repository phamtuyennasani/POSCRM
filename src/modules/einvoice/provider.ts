// Lớp kết nối hóa đơn điện tử chung (0.10.1, 2.1). Mỗi nhà cung cấp viết một bộ kết nối riêng;
// đổi nhà cung cấp không ảnh hưởng phần bán hàng (KE-HOACH mục 5.5).

export interface EInvoiceLine {
  /** Món, thu khác, giảm giá cả đơn (âm), làm tròn */
  kind: "item" | "surcharge" | "discount" | "rounding";
  name: string;
  unit: string;
  quantity: number; // số lượng thật (có thể lẻ)
  unitPrice: number; // VND, theo cách nhập giá của quán
  discount: number; // giảm giá của dòng, VND
  amount: number; // thành tiền theo cách nhập giá (đã trừ giảm giá dòng)
  amountBeforeTax: number; // thành tiền chưa thuế (phương pháp trực tiếp: bằng amount)
  vatRate: number | null; // 10, 8, 5, 0; null: không chịu thuế hoặc hóa đơn không tách thuế
  vatAmount: number;
}

export interface EInvoiceBuyer {
  name?: string; // người mua
  company?: string; // tên đơn vị
  taxCode?: string;
  address?: string;
  email?: string;
}

export interface EInvoiceInput {
  invoiceId: string; // mã nội bộ, dùng làm mã chống trùng phía nhà cung cấp
  orderCode: string;
  issuedAt: string; // thời điểm lập (ISO) = lúc thu đủ tiền
  /** VAT: hóa đơn giá trị gia tăng (khấu trừ); SALES: hóa đơn bán hàng (trực tiếp) */
  invoiceType: "VAT" | "SALES";
  pricesIncludeTax: boolean;
  seller: { name: string; taxCode: string; address: string };
  /** null: người mua không lấy thông tin, nhà cung cấp ghi theo mẫu đã đăng ký */
  buyer: EInvoiceBuyer | null;
  lines: EInvoiceLine[];
  taxBreakdown: { vatRate: number | null; amountBeforeTax: number; vatAmount: number }[];
  totalBeforeTax: number;
  totalTax: number;
  total: number;
  paymentMethod: string;
}

export interface EInvoiceIssued {
  providerInvoiceId: string;
  symbol: string | null; // ký hiệu hóa đơn
  number: string | null; // số hóa đơn
  lookupCode: string; // mã tra cứu in trên hóa đơn
  taxAuthorityCode: string | null; // mã cơ quan thuế
  lookupUrl: string | null;
}

export type EInvoiceStatus = "issued" | "pending" | "rejected" | "cancelled";

/** Lỗi do dữ liệu hóa đơn sai: không thử lại, cần người sửa. Lỗi khác coi là lỗi mạng. */
export class EInvoiceDataError extends Error {
  /** Nhận biết bằng thuộc tính vì `instanceof` sai khi module được nạp nhiều bản (Next dev). */
  readonly dataError = true;
}

export function isDataError(e: unknown): e is EInvoiceDataError {
  return (
    e instanceof EInvoiceDataError ||
    (typeof e === "object" && e !== null && (e as { dataError?: unknown }).dataError === true)
  );
}

export interface EInvoiceProvider {
  readonly name: string;
  issue(input: EInvoiceInput): Promise<EInvoiceIssued>;
  status(providerInvoiceId: string): Promise<EInvoiceStatus>;
  cancel(providerInvoiceId: string, reason: string): Promise<void>;
  /** Lập hóa đơn thay thế cho hóa đơn đã phát hành (2.1.10) */
  replace(providerInvoiceId: string, input: EInvoiceInput, reason: string): Promise<EInvoiceIssued>;
  /** Lập hóa đơn điều chỉnh: dòng âm là giảm; không có dòng là điều chỉnh thông tin */
  adjust(providerInvoiceId: string, input: EInvoiceInput, reason: string): Promise<EInvoiceIssued>;
  /** Tra cứu tên, địa chỉ theo mã số thuế (2.1.8); null nếu không tìm thấy */
  lookupTaxCode(taxCode: string): Promise<{ name: string; address: string } | null>;
}
