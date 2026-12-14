import "server-only";
import { enqueue, registerJobHandler, PermanentJobError } from "@/modules/queue/queue";
import { EInvoiceDataError, type EInvoiceInput, type EInvoiceProvider } from "./provider";
import { MockEInvoiceProvider } from "./mock-provider";

// Phát hành hóa đơn điện tử qua hàng đợi: mất mạng thì tự gửi bù khi có mạng lại.
// Bộ kết nối thật với nhà cung cấp của quán làm ở 0.10.3, đang chờ thông tin mục C0.1.

const g = globalThis as unknown as { __poscrmEInvoice?: EInvoiceProvider };

export function einvoiceProvider(): EInvoiceProvider {
  if (!g.__poscrmEInvoice) g.__poscrmEInvoice = new MockEInvoiceProvider("success");
  return g.__poscrmEInvoice;
}

export function setEInvoiceProvider(p: EInvoiceProvider) {
  g.__poscrmEInvoice = p;
}

export async function queueEInvoice(branchId: string, input: EInvoiceInput) {
  return enqueue({
    branchId,
    type: "einvoice.issue",
    payload: input,
    label: input.orderCode,
    dedupeKey: `einvoice:${input.invoiceId}`,
    maxAttempts: 50,
  });
}

registerJobHandler("einvoice.issue", async (job) => {
  try {
    return await einvoiceProvider().issue(job.payload as unknown as EInvoiceInput);
  } catch (e) {
    if (e instanceof EInvoiceDataError) throw new PermanentJobError(e.message);
    throw e;
  }
});
