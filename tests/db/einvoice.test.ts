import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { processOnce } from "@/modules/queue/queue";
import { queueEInvoice, setEInvoiceProvider } from "@/modules/einvoice/service";
import { MockEInvoiceProvider } from "@/modules/einvoice/mock-provider";
import type { EInvoiceInput } from "@/modules/einvoice/provider";
import { ensureSeed } from "./helpers";

let branchId = "";
beforeAll(async () => {
  branchId = (await ensureSeed()).branch.id;
});

function sample(id: string): EInvoiceInput {
  return {
    invoiceId: id,
    orderCode: "HD-000318",
    issuedAt: new Date().toISOString(),
    seller: { name: "Nhà hàng Thử", taxCode: "0101234567", address: "Hà Nội" },
    buyer: null,
    lines: [
      {
        name: "Lẩu thái",
        unit: "nồi",
        quantity: 2,
        unitPrice: 180000,
        amount: 333333,
        vatRate: 8,
        vatAmount: 26667,
      },
    ],
    totalBeforeTax: 333333,
    totalTax: 26667,
    total: 360000,
    paymentMethod: "TM",
  };
}

// T0.12 Hóa đơn điện tử: bộ kết nối giả trả lỗi thì việc được xếp lại hàng đợi
describe("T0.12 hóa đơn điện tử qua hàng đợi", () => {
  it("mất mạng thì xếp lại, có mạng thì phát hành được", async () => {
    const mock = new MockEInvoiceProvider("network-error");
    setEInvoiceProvider(mock);
    const job = await queueEInvoice(branchId, sample(`inv-${Date.now()}`));
    await processOnce();
    let j = await prisma.outboxJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(j.status).toBe("RETRYING");
    expect(j.lastError).toContain("mất internet");

    mock.mode = "success";
    await prisma.outboxJob.update({
      where: { id: job.id },
      data: { runAt: new Date(Date.now() - 1000) },
    });
    await processOnce();
    j = await prisma.outboxJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(j.status).toBe("DONE");
    expect((j.result as { lookupCode: string }).lookupCode).toMatch(/^TC/);
  });

  it("lỗi dữ liệu thì dừng, không thử lại", async () => {
    setEInvoiceProvider(new MockEInvoiceProvider("data-error"));
    const job = await queueEInvoice(branchId, sample(`inv-bad-${Date.now()}`));
    await processOnce();
    const j = await prisma.outboxJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(j.status).toBe("FAILED");
    expect(j.lastError).toContain("Mã số thuế");
  });
});
