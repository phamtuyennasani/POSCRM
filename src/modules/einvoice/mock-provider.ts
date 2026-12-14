import {
  EInvoiceDataError,
  type EInvoiceInput,
  type EInvoiceIssued,
  type EInvoiceProvider,
  type EInvoiceStatus,
} from "./provider";

// Bộ kết nối giả để kiểm thử (0.10.2): trả về thành công, lỗi mạng, lỗi dữ liệu hoặc chậm.
export type MockMode = "success" | "network-error" | "data-error" | "slow";

export class MockEInvoiceProvider implements EInvoiceProvider {
  readonly name = "Thử nghiệm (giả lập)";
  private issued = new Map<string, EInvoiceIssued>();

  constructor(
    public mode: MockMode = "success",
    private slowMs = 3000,
  ) {}

  async issue(input: EInvoiceInput): Promise<EInvoiceIssued> {
    if (this.mode === "network-error")
      throw new Error("Không kết nối được nhà cung cấp hóa đơn (mất internet)");
    if (this.mode === "data-error")
      throw new EInvoiceDataError("Mã số thuế người mua không hợp lệ");
    if (this.mode === "slow") await new Promise((r) => setTimeout(r, this.slowMs));
    const existing = this.issued.get(input.invoiceId);
    if (existing) return existing; // nhà cung cấp chống trùng theo mã hóa đơn nội bộ
    const n = this.issued.size + 1;
    const result: EInvoiceIssued = {
      providerInvoiceId: `MOCK-${n.toString().padStart(7, "0")}`,
      lookupCode: `TC${Date.now().toString(36).toUpperCase()}${n}`,
      taxAuthorityCode: `M1-26-GIA-LAP-${n.toString().padStart(8, "0")}`,
      lookupUrl: null,
    };
    this.issued.set(input.invoiceId, result);
    return result;
  }

  async status(): Promise<EInvoiceStatus> {
    return "issued";
  }

  async cancel(): Promise<void> {}

  async adjust(_id: string, input: EInvoiceInput): Promise<EInvoiceIssued> {
    return this.issue({ ...input, invoiceId: `${input.invoiceId}-DC` });
  }
}
