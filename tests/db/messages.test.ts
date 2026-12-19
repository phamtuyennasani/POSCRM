import { it, expect, vi, afterEach } from "vitest";
import { prisma, transaction } from "@/lib/db";
import { newId } from "@/lib/id";
import { ensureSeed, userId } from "./helpers";
import { messageInput, samples } from "@/modules/messages/shared";
import { messaging, deliver, eventMessage, dailyMessages } from "@/modules/messages/service";
import "@/modules/messages/worker";
import { processOnce } from "@/modules/queue/queue";
import { currentDay } from "@/modules/inventory/ledger";
import { createHmac } from "node:crypto";
import { signedCredit } from "@/modules/guest/credit";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it("T5.10 báo có chỉ nhận chữ ký khớp và thời gian còn hạn", () => {
  const key = newId() + newId();
  vi.stubEnv("POS_CREDIT_SECRET", key);
  const time = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify({
    reference: "ref",
    memo: "DH000012",
    direction: "IN",
    currency: "VND",
    amount: 50000,
  });
  const sig = createHmac("sha256", key)
    .update(time + "." + body)
    .digest("hex");
  expect(signedCredit(body, time, sig).amount).toBe(50000);
  expect(() => signedCredit(body + " ", time, sig)).toThrow();
  expect(() => signedCredit(body, "1000000000", sig)).toThrow();
});
it("T5.12, T5.13 mất mạng giữ nguyên giao dịch, thử lại cùng mã chỉ gửi một lần", async () => {
  const branchId = (await ensureSeed()).branch.id;
  const actor = { branchId, userId: await userId("minh"), userName: "Minh" };
  const config = (event: string) =>
    messaging(
      actor,
      messageInput.parse({
        op: "template",
        event,
        channel: "EMAIL",
        destination: "owner@example.invalid",
        enabled: true,
        body: samples[event as keyof typeof samples],
      }),
      newId(),
    );
  vi.stubEnv("POS_MESSAGE_URL", "https://example.invalid/message");
  vi.stubEnv("POS_MESSAGE_TOKEN", newId());
  const fetchMock = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue(new Response("ok"));
  vi.stubGlobal("fetch", fetchMock);
  await config("REFUND");
  const id = newId();
  const send = () =>
    transaction((tx) => eventMessage(tx, branchId, "REFUND", id, { tiền: "50.000đ", mã: "PH01" }));
  await send();
  await send();
  const log = await prisma.messageLog.findFirstOrThrow({ where: { branchId, event: "REFUND" } });
  const where = { dedupeKey: "msg:" + log.dedupeKey };
  await prisma.outboxJob.update({ where, data: { runAt: new Date(0) } });
  await processOnce(1);
  expect((await prisma.outboxJob.findUniqueOrThrow({ where })).status).toBe("RETRYING");
  expect((await prisma.messageLog.findUniqueOrThrow({ where: { id: log.id } })).sentAt).toBeNull();
  const customer = await prisma.customer.create({
    data: {
      branchId,
      name: "Khách ngoại tuyến",
      phone: "0900987412",
      email: "guest@example.invalid",
    },
  });
  expect(await prisma.customer.count({ where: { id: customer.id } })).toBe(1);
  await prisma.outboxJob.update({ where, data: { runAt: new Date(0) } });
  await processOnce(1);
  await deliver(log.id);
  expect((await prisma.outboxJob.findUniqueOrThrow({ where })).status).toBe("DONE");
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls[0][1].headers["Idempotency-Key"]).toBe(
    fetchMock.mock.calls[1][1].headers["Idempotency-Key"],
  );
  await config("DAY");
  const today = await currentDay(branchId);
  await dailyMessages(branchId, today);
  await dailyMessages(branchId, today);
  expect(await prisma.messageLog.count({ where: { branchId, event: "DAY" } })).toBe(1);
  const input = messageInput.parse({
    op: "send",
    channel: "EMAIL",
    customers: [customer.id],
    body: "Chào {khách}",
  });
  const key = newId();
  await messaging(actor, input, key);
  await messaging(actor, input, key);
  expect(
    await prisma.messageLog.count({
      where: { branchId, event: "BULK", body: "Chào Khách ngoại tuyến" },
    }),
  ).toBe(1);
  await prisma.messageTemplate.deleteMany({ where: { branchId } });
  await prisma.outboxJob.deleteMany({ where: { branchId, type: "message.send" } });
});
