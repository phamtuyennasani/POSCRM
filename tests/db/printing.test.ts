import { beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import net from "node:net";
import { prisma } from "@/lib/db";
import { renderDoc } from "@/modules/printing/render";
import { sampleReceipt } from "@/modules/printing/samples";
import { queuePrint } from "@/modules/printing/print-service";
import { processOnce } from "@/modules/queue/queue";
import { rasterImage } from "@/modules/printing/escpos";
import { ensureSeed } from "./helpers";

let branchId = "";
beforeAll(async () => {
  branchId = (await ensureSeed()).branch.id;
  process.env.PRINT_DRY_RUN_DIR = "./tmp/print-test";
  // Bài khác chạy trước có thể để lại hơn 10 việc chờ in; mỗi lượt hàng đợi chỉ nhận 10 việc cũ nhất
  await prisma.outboxJob.deleteMany({ where: { status: { in: ["PENDING", "RETRYING"] } } });
});

// T0.11 In: hóa đơn mẫu dựng ra ảnh đúng chiều rộng khổ giấy
describe("T0.11 dựng hóa đơn thành ảnh", () => {
  it("khổ 80mm rộng 576 điểm, khổ 58mm rộng 384 điểm", async () => {
    const doc = sampleReceipt({ name: "Nhà hàng Thử", address: "12 Lê Lợi" });
    const r80 = await renderDoc(doc, 80);
    const r58 = await renderDoc(doc, 58);
    expect(r80.width).toBe(576);
    expect(r58.width).toBe(384);
    expect(r80.bits.length).toBe((576 / 8) * r80.height);
    expect(r58.height).toBeGreaterThan(r80.height); // khổ hẹp xuống dòng nhiều hơn
    expect(r80.png.subarray(1, 4).toString()).toBe("PNG");
    // Có điểm đen (chữ thật sự được vẽ)
    expect(r80.bits.some((b) => b !== 0)).toBe(true);
  });

  it("lệnh in ảnh ESC/POS chia dải đúng kích thước", () => {
    const bits = new Uint8Array((576 / 8) * 300);
    const out = rasterImage(bits, 576, 300, 256);
    expect(out.length).toBe(8 * 2 + bits.length);
    expect([...out.subarray(0, 4)]).toEqual([0x1d, 0x76, 0x30, 0x00]);
  });
});

describe("in qua hàng đợi", () => {
  it("máy in ra file lưu được ảnh phiếu", async () => {
    const printer = await prisma.printer.findFirstOrThrow({ where: { branchId, host: "file" } });
    const job = await queuePrint({
      branchId,
      printerId: printer.id,
      doc: sampleReceipt({ name: "Thử" }),
      dedupeKey: `test:sample:${Date.now()}`,
    });
    await processOnce();
    const done = await prisma.outboxJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(done.status).toBe("DONE");
    const files = (done.result as { files: string[] }).files;
    expect(existsSync(files[0])).toBe(true);
    expect(readFileSync(files[0]).subarray(1, 4).toString()).toBe("PNG");
  });

  it("máy in mạng nhận đúng lệnh ESC/POS qua cổng TCP", async () => {
    const received: Buffer[] = [];
    const server = net.createServer((s) => s.on("data", (d) => received.push(d)));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as net.AddressInfo).port;
    const printer = await prisma.printer.create({
      data: {
        branchId,
        name: "Máy in giả TCP",
        host: "127.0.0.1",
        port,
        paperWidth: 58,
        purposes: ["receipt"],
      },
    });
    const job = await queuePrint({
      branchId,
      printerId: printer.id,
      doc: sampleReceipt({ name: "Thử" }),
      openDrawer: true,
    });
    await processOnce();
    await new Promise((r) => setTimeout(r, 100));
    server.close();
    const all = Buffer.concat(received);
    expect((await prisma.outboxJob.findUniqueOrThrow({ where: { id: job.id } })).status).toBe(
      "DONE",
    );
    expect([...all.subarray(0, 2)]).toEqual([0x1b, 0x40]); // khởi tạo
    expect(all.includes(Buffer.from([0x1b, 0x70, 0x00]))).toBe(true); // mở két
    expect(all.includes(Buffer.from([0x1d, 0x56, 0x42]))).toBe(true); // cắt giấy
    await prisma.printer.update({
      where: { id: printer.id },
      data: { deletedAt: new Date(), active: false },
    });
  });

  it("máy in không kết nối được thì việc in chờ thử lại, báo lỗi rõ", async () => {
    const printer = await prisma.printer.create({
      data: {
        branchId,
        name: "Máy in tắt",
        host: "127.0.0.1",
        port: 1,
        paperWidth: 80,
        purposes: ["kitchen"],
      },
    });
    const job = await queuePrint({
      branchId,
      printerId: printer.id,
      doc: sampleReceipt({ name: "Thử" }),
    });
    await processOnce();
    const j = await prisma.outboxJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(j.status).toBe("RETRYING");
    expect(j.lastError).toMatch(/Máy in 127\.0\.0\.1:1/);
    const p = await prisma.printer.findUniqueOrThrow({ where: { id: printer.id } });
    expect(p.lastStatus).toBe("error");
    await prisma.printer.update({
      where: { id: printer.id },
      data: { deletedAt: new Date(), active: false },
    });
  });
});
