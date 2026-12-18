import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { processOnce } from "@/modules/queue/queue";
import { queueEInvoice, setEInvoiceProvider } from "@/modules/einvoice/service";
import { MockEInvoiceProvider } from "@/modules/einvoice/mock-provider";
import { getSettings, updateSettings } from "@/modules/settings/settings";
import { findSession } from "@/modules/auth/session";
import { actorOf } from "@/server/auth";
import { ensureSeed, loginAs, paidOrderWithEInvoice } from "./helpers";

let branchId = "";
let actor: ReturnType<typeof actorOf>;
let saved: Awaited<ReturnType<typeof getSettings>>;
beforeAll(async () => {
  branchId = (await ensureSeed()).branch.id;
  const s = (await findSession(await loginAs("minh", "chuquan123")))!;
  actor = actorOf(s, { deviceName: null, ip: null, userAgent: null, token: null });
  saved = await getSettings(branchId);
  await updateSettings(actor, {
    "einvoice.provider": "mock",
    "store.taxCode": "0101234567",
    "store.address": "1 Lê Lợi, Hà Nội",
  });
});
afterAll(async () => {
  setEInvoiceProvider(null);
  await updateSettings(actor, {
    "einvoice.provider": saved["einvoice.provider"],
    "store.taxCode": saved["store.taxCode"],
    "store.address": saved["store.address"],
  });
});

async function due(jobId: string) {
  await prisma.outboxJob.update({
    where: { id: jobId },
    data: { runAt: new Date(Date.now() - 1000) },
  });
}

// T0.12 Hóa đơn điện tử: bộ kết nối giả trả lỗi thì việc được xếp lại hàng đợi
describe("T0.12 hóa đơn điện tử qua hàng đợi", () => {
  it("mất mạng thì xếp lại, có mạng thì phát hành được", async () => {
    const mock = new MockEInvoiceProvider("network-error");
    setEInvoiceProvider(mock);
    const inv = await paidOrderWithEInvoice(branchId, `T012-A-${Date.now()}`);
    const job = await queueEInvoice(branchId, inv.id, "Hóa đơn T0.12");
    await processOnce(50);
    let j = await prisma.outboxJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(j.status).toBe("RETRYING");
    expect(j.lastError).toContain("mất internet");

    mock.mode = "success";
    await due(job.id);
    await processOnce(50);
    j = await prisma.outboxJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(j.status).toBe("DONE");
    expect((j.result as { lookupCode: string }).lookupCode).toMatch(/^TC/);
  });

  it("lỗi dữ liệu thì dừng, không thử lại", async () => {
    setEInvoiceProvider(new MockEInvoiceProvider("data-error"));
    const inv = await paidOrderWithEInvoice(branchId, `T012-B-${Date.now()}`);
    const job = await queueEInvoice(branchId, inv.id, "Hóa đơn T0.12 lỗi");
    await processOnce(50);
    const j = await prisma.outboxJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(j.status).toBe("FAILED");
    expect(j.lastError).toContain("Mã số thuế");
  });

  it("chặn phát hành khi tổng khoản thu khác số đã chốt", async () => {
    setEInvoiceProvider(new MockEInvoiceProvider("success"));
    const inv = await paidOrderWithEInvoice(branchId, `T012-C-${Date.now()}`);
    await prisma.payment.updateMany({
      where: { orderId: inv.orderId },
      data: { amount: { decrement: 1 } },
    });
    const job = await queueEInvoice(branchId, inv.id, "Hóa đơn T0.12 lệch tiền");
    await processOnce(50);
    const j = await prisma.outboxJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(j.status).toBe("FAILED");
    expect(j.lastError).toContain("Tiền đã thu không khớp");
  });
});
