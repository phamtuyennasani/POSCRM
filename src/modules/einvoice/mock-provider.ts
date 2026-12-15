import {
  EInvoiceDataError,
  type EInvoiceInput,
  type EInvoiceIssued,
  type EInvoiceProvider,
  type EInvoiceStatus,
} from "./provider";

// Nhà cung cấp "Thử nghiệm" (0.10.2, 2.1.3): dùng để tập và kiểm thử khi chưa có tài khoản thật.
// Chế độ: thành công, giả lập mất mạng, giả lập lỗi dữ liệu, chậm. Mã số thuế bắt đầu bằng 000
// được coi là không tồn tại (lỗi dữ liệu) để thử màn xử lý lỗi.
export type MockMode = "success" | "network-error" | "data-error" | "slow";

export class MockEInvoiceProvider implements EInvoiceProvider {
  readonly name = "Thử nghiệm (giả lập)";
  /** Kết quả theo mã nội bộ: nhà cung cấp chống trùng, gửi lại không ra hóa đơn thứ hai */
  readonly issued = new Map<string, EInvoiceIssued>();
  /** Số lần thật sự lập hóa đơn mới theo mã nội bộ (để kiểm thử không trùng) */
  readonly created = new Map<string, number>();
  readonly cancelled = new Set<string>();
  /** Số hóa đơn giả lập tăng dần, bắt đầu theo giờ khởi động để không trùng sau khi khởi động lại */
  private counter = Math.floor(Date.now() / 1000) % 10_000_000;

  constructor(
    public mode: MockMode = "success",
    private slowMs = 3000,
  ) {}

  private async check(input?: EInvoiceInput) {
    if (this.mode === "network-error")
      throw new Error("Không kết nối được nhà cung cấp hóa đơn (mất internet)");
    if (this.mode === "data-error")
      throw new EInvoiceDataError("Mã số thuế người mua không hợp lệ");
    if (this.mode === "slow") await new Promise((r) => setTimeout(r, this.slowMs));
    if (input) {
      if (!/^\d{10}(-\d{3})?$/.test(input.seller.taxCode))
        throw new EInvoiceDataError("Mã số thuế người bán không hợp lệ");
      const code = input.buyer?.taxCode;
      if (code && (!/^\d{10}(-\d{3})?$/.test(code) || code.startsWith("000")))
        throw new EInvoiceDataError(`Mã số thuế người mua ${code} không tồn tại`);
    }
  }

  private make(id: string, issuedAt: string): EInvoiceIssued {
    const existing = this.issued.get(id);
    if (existing) return existing;
    this.counter += 1;
    const n = this.counter;
    const yy = issuedAt.slice(2, 4);
    const result: EInvoiceIssued = {
      providerInvoiceId: `MOCK-${n.toString().padStart(7, "0")}`,
      symbol: `C${yy}TMK`,
      number: n.toString().padStart(8, "0"),
      lookupCode: `TC${Date.now().toString(36).toUpperCase()}${n}`,
      taxAuthorityCode: `M1-${yy}-GIA-LAP-${n.toString().padStart(8, "0")}`,
      lookupUrl: null,
    };
    this.issued.set(id, result);
    this.created.set(id, (this.created.get(id) ?? 0) + 1);
    return result;
  }

  async issue(input: EInvoiceInput): Promise<EInvoiceIssued> {
    await this.check(input);
    return this.make(input.invoiceId, input.issuedAt);
  }

  async status(): Promise<EInvoiceStatus> {
    return "issued";
  }

  async cancel(providerInvoiceId: string): Promise<void> {
    await this.check();
    this.cancelled.add(providerInvoiceId);
  }

  async replace(_id: string, input: EInvoiceInput): Promise<EInvoiceIssued> {
    await this.check(input);
    return this.make(input.invoiceId, input.issuedAt);
  }

  async adjust(_id: string, input: EInvoiceInput): Promise<EInvoiceIssued> {
    await this.check(input);
    return this.make(input.invoiceId, input.issuedAt);
  }

  async lookupTaxCode(taxCode: string) {
    if (this.mode === "network-error")
      throw new Error("Không kết nối được nhà cung cấp hóa đơn (mất internet)");
    if (!/^\d{10}(-\d{3})?$/.test(taxCode) || taxCode.startsWith("000")) return null;
    return {
      name: `Công ty thử nghiệm MST ${taxCode}`,
      address: "Số 1 đường Thử Nghiệm, Quận 1, TP. Hồ Chí Minh",
    };
  }
}
