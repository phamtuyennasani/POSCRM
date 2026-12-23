import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { prisma } from "@/lib/db";
import { newId } from "@/lib/id";
import type { AuditActor } from "@/modules/audit/audit";
import {
  createAgent,
  listAgents,
  type AgentList,
  removeAgent,
  renewAgentCode,
  requestScan,
} from "@/modules/printing/agents";
import { newer, type AgentPlatform } from "@/modules/printing/agent-release";
import { pollForAgent, pollSchema } from "@/modules/printing/agent-poll";
import { decideHeld, printQueue, sweepDeliveries } from "@/modules/printing/delivery";
import { kitchenPrintVersion } from "@/modules/printing/kitchen-print";
import { queuePrint, type PrintPayload } from "@/modules/printing/print-service";
import { counterOutput, openCashDrawer, printAtCounter } from "@/modules/printing/receipt-printer";
import { getPosSetup } from "@/modules/orders/pos-setup";
import { processOnce } from "@/modules/queue/queue";
import { updateSettings } from "@/modules/settings/settings";
import { savePrinter } from "@/modules/system/printers";
import { createUser } from "@/modules/users/users";
import * as pairRoute from "@/app/api/tram-in/ghep/route";
import * as resultRoute from "@/app/api/tram-in/ket-qua/route";
import * as deviceRoute from "@/app/api/tram-in/may-in/route";
import * as installerRoute from "@/app/api/tram-in/bo-cai/route";
import * as agentsRoute from "@/app/api/admin/print-agents/route";
import * as agentRoute from "@/app/api/admin/print-agents/[id]/route";
import { ensureSeed, loginAs, noParams, request, resetUser } from "./helpers";

// 8B Trạm in: ghép bằng mã, giao phiếu, chống in lặp, phiếu chờ lâu, máy dự phòng ở trạm khác.

let actor: AuditActor;
let other: AuditActor; // chi nhánh thứ hai
let seq = 0;

const minutes = (n: number) => new Date(Date.now() - n * 60_000);
const job = (id: string) => prisma.outboxJob.findUniqueOrThrow({ where: { id } });

const at = (id: string) => ({ params: Promise.resolve({ id }) });
const agentRequest = (id: string, method: string, token: string, body?: object) =>
  request(`/api/admin/print-agents/${id}`, { method, token, body });

/** Trạm giả: gọi đúng các địa chỉ mà chương trình Windows gọi. */
class Station {
  constructor(
    readonly id: string,
    readonly key: string,
  ) {}
  static async pair(
    name: string,
    by = actor,
    opts: { scan?: boolean; platform?: AgentPlatform } = {},
  ) {
    const { id, code } = await createAgent(by, name);
    const r = await pairRoute.POST(
      request("/api/tram-in/ghep", {
        body: { code, computer: "PC-THU", version: "1.0.0", platform: opts.platform },
        headers: { "x-forwarded-for": `10.9.8.${++seq % 250}` },
      }),
      noParams,
    );
    expect(r.status).toBe(200);
    const s = new Station(id, (await r.json()).key);
    if (!opts.scan) await s.devices([]);
    return s;
  }
  private req(url: string, body: unknown) {
    return request(url, { body, headers: { authorization: `TramIn ${this.key}` } });
  }
  poll(holding: string[] = [], ms = 0, platform: AgentPlatform = "windows") {
    return pollForAgent(
      this.req("/api/tram-in/lay", {}),
      { version: "1.0.0", platform, holding, scanning: false },
      ms,
    );
  }
  async take(holding: string[] = []) {
    return (await this.poll(holding)).tickets;
  }
  report(results: object[]) {
    return resultRoute.POST(this.req("/api/tram-in/ket-qua", { results }), noParams);
  }
  devices(devices: object[]) {
    return deviceRoute.POST(this.req("/api/tram-in/may-in", { devices }), noParams);
  }
  installer(query = "") {
    return installerRoute.GET(this.req(`/api/tram-in/bo-cai${query}`, undefined), noParams);
  }
  /** Giả như trạm đã im lặng một lúc. */
  async silent(ms = 31_000) {
    await prisma.printAgent.update({
      where: { id: this.id },
      data: { lastSeenAt: new Date(Date.now() - ms) },
    });
  }
}

async function printerOf(s: Station | null, extra: object = {}, by = actor) {
  const p = await savePrinter(by, null, {
    name: `Máy ${++seq}`,
    via: s ? "agent" : "server",
    agentId: s?.id ?? null,
    host: "192.168.1.50",
    purposes: ["kitchen"],
    ...extra,
  });
  return p.id;
}

async function print(printerId: string, extra: Partial<PrintPayload> & { by?: AuditActor } = {}) {
  const { by = actor, ...rest } = extra;
  const j = await queuePrint({
    branchId: by.branchId,
    printerId,
    doc: { title: `Phiếu ${++seq}`, blocks: [{ type: "text", text: "Bò lúc lắc" }] },
    // Phiếu bếp thật luôn kèm số này; thiếu thì bị coi là lệnh cũ khi quán từng tắt bật in phiếu bếp.
    kitchenPrintVersion: (await kitchenPrintVersion(by.branchId)) ?? undefined,
    ...rest,
  });
  await processOnce();
  return j.id;
}

let inUse: string[];

beforeAll(async () => {
  const { branch } = await ensureSeed();
  // Mỗi bài ở đây tắt hết máy in đang có. Xong thì trả lại, vì các tệp chạy sau cũng dùng.
  const printers = await prisma.printer.findMany({ where: { active: true, deletedAt: null } });
  inUse = printers.map((p) => p.id);
  actor = { branchId: branch.id, userId: null, userName: "Thử" };
  const b2 = await prisma.branch.create({ data: { code: "TI2", name: "Trạm in chi nhánh 2" } });
  other = { branchId: b2.id, userId: null, userName: "Thử" };
  await resetUser("mai");
});

beforeEach(async () => {
  await prisma.outboxJob.deleteMany({});
  await prisma.printer.updateMany({ data: { active: false, deletedAt: new Date() } });
  await prisma.printAgent.updateMany({
    data: { deletedAt: new Date(), keyHash: null, codeHash: null, online: false },
  });
});

afterAll(async () => {
  await prisma.outboxJob.deleteMany({});
  await prisma.printer.updateMany({
    where: { id: { in: inUse } },
    data: { active: true, deletedAt: null },
  });
  await prisma.branch.update({
    where: { id: other.branchId },
    data: { active: false, deletedAt: new Date() },
  });
});

describe("T8B.1 ghép trạm và phân quyền theo chi nhánh", () => {
  const pair = (code: string) =>
    pairRoute.POST(request("/api/tram-in/ghep", { body: { code } }), noParams);

  it("mã chỉ dùng một lần, gõ thường hay thiếu gạch vẫn nhận, quá hạn thì từ chối", async () => {
    const a = await createAgent(actor, "Quầy");
    expect(a.code).toMatch(/^[2-9A-Z]{4}-[2-9A-Z]{4}$/);
    expect((await pair(a.code.toLowerCase().replace("-", " "))).status).toBe(200);
    expect((await pair(a.code)).status).toBe(404);
    const b = await createAgent(actor, "Bếp");
    await prisma.printAgent.update({ where: { id: b.id }, data: { codeExpiresAt: minutes(1) } });
    expect((await pair(b.code)).status).toBe(404);
    const row = await prisma.printAgent.findUniqueOrThrow({ where: { id: a.id } });
    expect(row.codeHash).toBeNull();
    expect(row.keyHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("trạm chi nhánh này không lấy và không báo thay phiếu của chi nhánh kia", async () => {
    const here = await Station.pair("Quầy 1");
    const there = await Station.pair("Quầy 2", other);
    await here.poll();
    await there.poll();
    const id = await print(await printerOf(here));
    expect(await there.take()).toHaveLength(0);
    const [t] = await here.take();
    expect(t.key).toBe(`${id}:0`);
    await there.report([{ key: t.key, ok: true }]);
    expect((await job(id)).status).toBe("SENT");
    // Không gắn được máy in vào trạm của chi nhánh khác
    await expect(printerOf(there, {}, actor)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("gỡ trạm hoặc ghép lại ở máy khác thì khóa cũ hết hiệu lực ngay, kể cả đang chờ phiếu", async () => {
    const s = await Station.pair("Quầy");
    await s.poll();
    const waiting = s.poll([], 5_000);
    const failed = expect(waiting).rejects.toMatchObject({ code: "AGENT_REVOKED", status: 401 });
    await new Promise((r) => setTimeout(r, 100));
    const { code } = await renewAgentCode(actor, s.id);
    await pair(code);
    await failed;
    const again = await Station.pair("Quầy 2");
    await removeAgent(actor, again.id);
    await expect(again.poll()).rejects.toMatchObject({ code: "AGENT_REVOKED" });
    expect((await again.report([])).status).toBe(401);
  });

  it("chỉ người có quyền hệ thống mới thêm được trạm; người lạ không có khóa thì bị từ chối", async () => {
    const cashier = await loginAs("mai", "1111");
    const r = await agentsRoute.POST(
      request("/api/admin/print-agents", { token: cashier, body: { name: "Lén" } }),
      noParams,
    );
    expect(r.status).toBe(403);
    const none = request("/api/tram-in/lay", { body: {} });
    await expect(
      pollForAgent(none, { version: "", platform: "windows", holding: [], scanning: false }, 0),
    ).rejects.toMatchObject({
      status: 401,
    });
  });
});

describe("8B.13 chọn chi nhánh khi thêm trạm", () => {
  it("chủ quán thêm và quản lý được trạm của chi nhánh khác mà không đổi nơi làm việc", async () => {
    // Chủ quán riêng của bài này: các tệp chạy trước còn để lại chi nhánh cho tài khoản minh,
    // dùng chung thì danh sách chi nhánh thay đổi theo thứ tự chạy.
    const account = { username: "tramin.chuquan", secret: "chuquan123" };
    const ownerRole = await prisma.role.findFirstOrThrow({
      where: { branchId: actor.branchId, code: "OWNER" },
    });
    const owner = await createUser(actor, {
      ...account,
      displayName: "Chủ quán thử trạm in",
      loginMethod: "PASSWORD",
      roleId: ownerRole.id,
      ownDataOnly: false,
    });
    const token = await loginAs(account.username, account.secret);
    const add = (body: object) =>
      agentsRoute.POST(request("/api/admin/print-agents", { token, body }), noParams);
    const list = async () =>
      (await (
        await agentsRoute.GET(request("/api/admin/print-agents", { token }), noParams)
      ).json()) as AgentList;

    // Chưa phải chủ quán ở nơi đó: không thêm được, không thấy trạm của nơi đó
    const foreign = await createAgent(other, "Của người khác");
    expect((await add({ name: "Lén", branchId: other.branchId })).status).toBe(403);
    expect((await add({ name: "Lén", branchId: newId() })).status).toBe(403);
    expect(
      (await agentRoute.DELETE(agentRequest(foreign.id, "DELETE", token), at(foreign.id))).status,
    ).toBe(403);
    expect(await list()).toMatchObject({ branchId: actor.branchId, others: [] });

    const role = await prisma.role.create({
      data: { branchId: other.branchId, code: "OWNER", name: "Chủ quán", isSystem: true },
    });
    const member = { branchId: other.branchId, userId: owner.id };
    await prisma.userBranchRole.create({ data: { ...member, roleId: role.id } });
    try {
      const here = await (await add({ name: "Quầy" })).json();
      const there = await (await add({ name: "Quầy 2", branchId: other.branchId })).json();
      const seen = await list();
      expect(seen.branches.map((b) => b.id).sort()).toEqual(
        [actor.branchId, other.branchId].sort(),
      );
      expect(seen.agents.map((a) => a.id)).toEqual([here.id]);
      expect(seen.others.map((a) => [a.id, a.branch.id])).toEqual([
        [foreign.id, other.branchId],
        [there.id, other.branchId],
      ]);

      // Ghép bằng mã đó thì trạm thuộc đúng chi nhánh đã chọn
      const paired = await pairRoute.POST(
        request("/api/tram-in/ghep", { body: { code: there.code } }),
        noParams,
      );
      expect(await paired.json()).toMatchObject({ branch: "Trạm in chi nhánh 2" });

      // Đổi tên, lấy mã mới, gỡ ngay tại đây; nhật ký nằm ở chi nhánh của trạm
      const rename = agentRequest(there.id, "PUT", token, { name: "Quầy B" });
      expect((await agentRoute.PUT(rename, at(there.id))).status).toBe(200);
      const code = agentRequest(there.id, "POST", token, { action: "code" });
      expect((await agentRoute.POST(code, at(there.id))).status).toBe(200);
      const gone = agentRequest(there.id, "DELETE", token);
      expect((await agentRoute.DELETE(gone, at(there.id))).status).toBe(200);
      const logs = await prisma.auditLog.findMany({
        where: { entityId: there.id, userId: owner.id },
        orderBy: { createdAt: "asc" },
      });
      expect(logs.map((l) => l.action).sort()).toEqual(
        ["agent.code", "agent.create", "agent.remove", "agent.rename"].sort(),
      );
      expect(new Set(logs.map((l) => l.branchId))).toEqual(new Set([other.branchId]));
    } finally {
      await prisma.userBranchRole.deleteMany({ where: { userId: owner.id } });
      await prisma.user.update({ where: { id: owner.id }, data: { active: false } });
      await prisma.role.delete({ where: { id: role.id } });
    }
  });
});

describe("8B.3 giao phiếu", () => {
  it("đang chờ thì phiếu mới tới ngay; in xong thành đã in, đúng lệnh ESC/POS", async () => {
    const s = await Station.pair("Quầy");
    await s.poll();
    const printer = await printerOf(s, { windowsName: "XP-80C" });
    const at = Date.now();
    const waiting = s.poll([], 5_000);
    await new Promise((r) => setTimeout(r, 50));
    const id = await print(printer, { openDrawer: true, copies: 2 });
    const { tickets } = await waiting;
    expect(Date.now() - at).toBeLessThan(2_500);
    expect(tickets[0].printer).toMatchObject({ id: printer, windows: "XP-80C" });
    const bytes = Buffer.from(tickets[0].data, "base64");
    expect([...bytes.subarray(0, 2)]).toEqual([0x1b, 0x40]);
    expect(bytes.includes(Buffer.from([0x1b, 0x70, 0x00]))).toBe(true);
    expect(bytes.toString("latin1").split("\x1dVB").length - 1).toBe(2); // hai liên, hai lần cắt
    await s.report([{ key: tickets[0].key, ok: true }]);
    expect(await job(id)).toMatchObject({ status: "DONE", attempts: 1, lockedBy: null });
    const p = await prisma.printer.findUniqueOrThrow({ where: { id: printer } });
    expect(p.lastStatus).toBe("ok");
  });

  it("mỗi máy in một phiếu một lúc, đúng thứ tự; máy khác không phải chờ", async () => {
    const s = await Station.pair("Quầy");
    await s.poll();
    const [a, b] = [await printerOf(s), await printerOf(s)];
    const first = await print(a);
    const second = await print(a);
    const bar = await print(b);
    const got = await s.take();
    expect(got.map((t) => t.key).sort()).toEqual([`${first}:0`, `${bar}:0`].sort());
    expect(await s.take(got.map((t) => t.key))).toHaveLength(0);
    await s.report([{ key: `${first}:0`, ok: true }]);
    expect((await s.take([`${bar}:0`])).map((t) => t.key)).toEqual([`${second}:0`]);
  });

  it("máy in báo lỗi thì thử lại sau, hết lượt thì thành lỗi cần xử lý", async () => {
    const s = await Station.pair("Quầy");
    await s.poll();
    const printer = await printerOf(s);
    const id = await print(printer);
    const [t] = await s.take();
    await s.report([{ key: t.key, ok: false, error: "Máy in không phản hồi" }]);
    expect(await job(id)).toMatchObject({
      status: "RETRYING",
      attempts: 1,
      lastError: "Máy in không phản hồi",
    });
    await prisma.outboxJob.update({ where: { id }, data: { runAt: new Date(), attempts: 9 } });
    await processOnce();
    const [again] = await s.take();
    expect(again.key).toBe(t.key); // cùng lượt: trạm đã in thì không in nữa
    await s.report([{ key: again.key, ok: false, error: "Máy in không phản hồi" }]);
    expect((await job(id)).status).toBe("FAILED");
  });
});

describe("T8B.2 rớt mạng quanh lúc in", () => {
  it("in xong mà chưa báo được: nối lại báo thì thành đã in, không giao lần hai", async () => {
    const s = await Station.pair("Quầy");
    await s.poll();
    const id = await print(await printerOf(s));
    const [t] = await s.take();
    await prisma.outboxJob.update({ where: { id }, data: { lockedAt: minutes(2) } });
    await sweepDeliveries();
    expect((await job(id)).status).toBe("WAITING"); // hết 60 giây giữ chỗ
    await s.report([{ key: t.key, ok: true }]);
    await s.report([{ key: t.key, ok: true }]);
    expect((await job(id)).status).toBe("DONE");
    expect(await s.take()).toHaveLength(0);
  });

  it("đứt mạng đúng lúc giao: trạm không giữ phiếu nên lần hỏi sau được giao lại ngay", async () => {
    const s = await Station.pair("Quầy");
    await s.poll();
    const id = await print(await printerOf(s));
    const [lost] = await s.take();
    await new Promise((r) => setTimeout(r, 5));
    const [t] = await s.take();
    expect(t.key).toBe(lost.key);
    // Trạm đang giữ thì chỉ gia hạn
    await prisma.outboxJob.update({ where: { id }, data: { lockedAt: minutes(0.9) } });
    expect(await s.take([t.key])).toHaveLength(0);
    expect((await job(id)).lockedAt!.getTime()).toBeGreaterThan(Date.now() - 5_000);
  });

  it("máy tính tắt giữa lúc in: hỏi thu ngân, chọn in thì thành lượt mới", async () => {
    const s = await Station.pair("Quầy");
    await s.poll();
    const id = await print(await printerOf(s));
    const [t] = await s.take();
    await s.report([{ key: t.key, ok: false, unsure: true }]);
    const { held } = await printQueue(actor.branchId);
    expect(held).toMatchObject([{ id, maybePrinted: true }]);
    await decideHeld(actor, id, true);
    await processOnce();
    expect((await s.take())[0].key).toBe(`${id}:1`);
    await expect(decideHeld(actor, id, true)).rejects.toMatchObject({ code: "RULE_VIOLATION" });
  });
});

describe("T8B.3 trạm tắt lâu rồi bật lại", () => {
  it("phiếu cũ quá 10 phút dừng lại hỏi, phiếu mới in ngay, chọn bỏ thì không in", async () => {
    const s = await Station.pair("Quầy");
    await s.poll();
    const printer = await printerOf(s);
    await s.silent(15 * 60_000);
    const old = await print(printer);
    await prisma.outboxJob.update({ where: { id: old }, data: { createdAt: minutes(15) } });
    const fresh = await print(printer);
    expect((await s.take()).map((t) => t.key)).toEqual([`${fresh}:0`]);
    expect(await job(old)).toMatchObject({ status: "HELD", lastError: "Chờ trạm in quá 10 phút." });
    await decideHeld(actor, old, false);
    expect(await job(old)).toMatchObject({
      status: "DONE",
      result: { skipped: "Thử chọn bỏ, không in." },
    });
    await s.report([{ key: `${fresh}:0`, ok: true }]);
    expect(await s.take()).toHaveLength(0);
  });

  it("lệnh mở két chờ quá 30 giây thì bỏ; hóa đơn in muộn thì không mở két", async () => {
    const s = await Station.pair("Quầy");
    await s.poll();
    const printer = await printerOf(s);
    const drawer = await print(printer, { drawerOnly: true });
    const bill = await print(printer, { openDrawer: true });
    await prisma.outboxJob.updateMany({
      where: { id: { in: [drawer, bill] } },
      data: { createdAt: minutes(1) },
    });
    const got = await s.take();
    expect(got.map((t) => t.key)).toEqual([`${bill}:0`]);
    const bytes = Buffer.from(got[0].data, "base64");
    expect(bytes.subarray(0, 12).includes(Buffer.from([0x1b, 0x70]))).toBe(false);
    expect((await job(drawer)).status).toBe("DONE");
  });

  it("trạm im lặng quá 30 giây: thu ngân thấy máy in lỗi, nối lại thì hết", async () => {
    const s = await Station.pair("Quầy");
    await s.poll();
    const id = await printerOf(s, { purposes: ["receipt"] });
    const state = async () =>
      (await getPosSetup(actor.branchId)).printers.find((p) => p.id === id)!;
    expect((await state()).ok).toBe(true);
    await s.silent();
    await sweepDeliveries();
    expect(await state()).toMatchObject({ ok: false, error: "Trạm in Quầy đang mất kết nối." });
    await s.poll();
    expect((await state()).ok).toBe(true);
  });
});

describe("T8B.4 và 8B.6 nhiều trạm, máy dự phòng", () => {
  it("hai trạm cùng chi nhánh hỏi cùng lúc: mỗi phiếu chỉ một trạm nhận", async () => {
    const [a, b] = [await Station.pair("Quầy"), await Station.pair("Bếp")];
    await a.poll();
    await b.poll();
    const main = await printerOf(a);
    const backup = await printerOf(b);
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) ids.push(await print(main, { backupPrinterId: backup }));
    const got = (await Promise.all([a.take(), b.take(), a.take(), b.take()])).flat();
    expect(got.length).toBeGreaterThan(0);
    expect(got.map((t) => t.key)).toEqual([...new Set(got.map((t) => t.key))]);
    expect(got.every((t) => t.printer.id === main)).toBe(true);
  });

  it("trạm chính tắt: phiếu chờ sang máy dự phòng ở trạm kia, không ghi chú gì", async () => {
    const [a, b] = [await Station.pair("Quầy"), await Station.pair("Bếp")];
    await a.poll();
    await b.poll();
    const [main, backup] = [await printerOf(a), await printerOf(b)];
    const id = await print(main, { backupPrinterId: backup });
    await a.silent();
    await sweepDeliveries();
    await processOnce();
    const [t] = await b.take();
    expect(t).toMatchObject({ key: `${id}:0`, printer: { id: backup } });
    expect((await job(id)).maybePrintedBy).toBeNull();
    await b.report([{ key: t.key, ok: true }]);
    expect((await job(id)).result).toMatchObject({ usedBackup: true, agent: "Bếp" });
  });

  it("trạm chính đã nhận rồi mất liên lạc: phiếu ở máy dự phòng dài hơn vì có dòng CÓ THỂ ĐÃ IN", async () => {
    const [a, b] = [await Station.pair("Quầy"), await Station.pair("Bếp")];
    await a.poll();
    await b.poll();
    const [main, backup] = [await printerOf(a), await printerOf(b)];
    const id = await print(main, { backupPrinterId: backup });
    const [first] = await a.take();
    await a.silent(90_000);
    await prisma.outboxJob.update({ where: { id }, data: { lockedAt: minutes(1.5) } });
    await sweepDeliveries();
    await processOnce();
    const [t] = await b.take();
    expect(t.key).toBe(first.key);
    expect(t.data.length).toBeGreaterThan(first.data.length);
    // Trạm chính nối lại, báo muộn cũng không đổi việc trạm kia đang làm
    await a.report([{ key: first.key, ok: true }]);
    expect(await job(id)).toMatchObject({ status: "SENT", lockedBy: `agent:${b.id}` });
  });
});

describe("8B.11 hóa đơn ở quầy", () => {
  it("trạm còn nối thì in qua trạm; mất kết nối thì chuyển sang trình duyệt và báo lý do", async () => {
    await updateSettings(actor, { "receipt.printVia": "printer" });
    const s = await Station.pair("Quầy");
    await s.poll();
    await printerOf(s, { name: "Máy quầy", purposes: ["receipt"], paperWidth: 58 });
    const doc = { title: "Hóa đơn", blocks: [] };
    const send = async () =>
      printAtCounter(await counterOutput(actor.branchId), {
        branchId: actor.branchId,
        doc,
        dedupeKey: `ti:${newId()}`,
      });
    expect(await send()).toEqual({ printer: "Máy quầy", slip: null });
    await s.silent();
    const r = await send();
    expect(r.slip).toMatchObject({ paper: 58, note: expect.stringContaining("Máy quầy") });
    const before = await prisma.outboxJob.count();
    await openCashDrawer(actor.branchId, "ti:ket");
    await expect(openCashDrawer(actor.branchId, "ti:ket2", { manual: true })).rejects.toMatchObject(
      { message: expect.stringContaining("chìa khóa") },
    );
    expect(await prisma.outboxJob.count()).toBe(before);
  });
});

describe("8B.7 và 8B.10 máy in tìm thấy, bộ cài", () => {
  it("trạm gửi danh sách máy in, trang Quản lý thấy; bấm tìm lại thì trạm được báo", async () => {
    const s = await Station.pair("Quầy", actor, { scan: true });
    expect((await s.poll()).scan).toBe(true); // vừa ghép xong thì tìm ngay
    await s.devices([
      { kind: "windows", name: "XP-80C", detail: "USB001" },
      { kind: "lan", name: "192.168.1.50", host: "192.168.1.50", port: 9100 },
    ]);
    expect((await s.poll()).scan).toBe(false);
    await requestScan(actor, s.id);
    expect((await s.poll()).scan).toBe(true);
    const row = await prisma.printAgent.findUniqueOrThrow({ where: { id: s.id } });
    expect(row.devices).toHaveLength(2);
  });

  it("bộ cài chỉ phát khi khớp thông tin đi kèm", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "tram-in-"));
    process.env.TRAM_IN_DIR = dir;
    try {
      const s = await Station.pair("Quầy");
      expect((await s.installer()).status).toBe(404);
      const exe = Buffer.from("MZ thử");
      const info = {
        version: "1.2.0",
        sha256: createHash("sha256").update(exe).digest("hex"),
        size: exe.length,
        signature: "x",
      };
      writeFileSync(path.join(dir, "TramIn.exe"), exe);
      writeFileSync(path.join(dir, "ban.json"), JSON.stringify(info));
      expect((await s.poll()).release).toMatchObject({ version: "1.2.0" });
      expect(Buffer.from(await (await s.installer()).arrayBuffer()).equals(exe)).toBe(true);
      writeFileSync(path.join(dir, "TramIn.exe"), Buffer.from("MZ bị đổi"));
      expect((await s.poll()).release).toBeNull();
    } finally {
      delete process.env.TRAM_IN_DIR;
    }
  });

  it("máy Mac nhận đúng bản Mac, máy Windows không bị đưa nhầm", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "tram-in-"));
    process.env.TRAM_IN_DIR = dir;
    const put = (installer: string, info: string, version: string) => {
      const body = Buffer.from(`${installer} ${version}`);
      const sha256 = createHash("sha256").update(body).digest("hex");
      writeFileSync(path.join(dir, installer), body);
      writeFileSync(
        path.join(dir, info),
        JSON.stringify({ version, sha256, size: body.length, signature: "x" }),
      );
    };
    try {
      const mac = await Station.pair("Quầy Mac", actor, { platform: "mac" });
      const windows = await Station.pair("Quầy Windows");
      const listed = async (s: Station) => {
        const { installers, agents } = await listAgents(actor.branchId, []);
        return { installers, outdated: agents.find((a) => a.id === s.id)!.outdated };
      };
      put("TramIn.exe", "ban.json", "1.2.0");
      expect((await mac.poll([], 0, "mac")).release).toBeNull(); // mới có bản Windows
      expect(await listed(mac)).toEqual({
        installers: { windows: expect.any(Number), mac: null },
        outdated: false,
      });
      expect((await listed(windows)).outdated).toBe(true);

      put("TramIn-Mac.zip", "ban-mac.json", "1.3.0");
      expect((await mac.poll([], 0, "mac")).release).toMatchObject({ version: "1.3.0" });
      expect((await windows.poll()).release).toMatchObject({ version: "1.2.0" });
      expect((await listed(mac)).outdated).toBe(true);
      const file = await mac.installer("?may=mac");
      expect(await file.text()).toBe("TramIn-Mac.zip 1.3.0");
      expect(file.headers.get("content-disposition")).toContain('"TramIn-Mac.zip"');
      expect(await (await windows.installer()).text()).toBe("TramIn.exe 1.2.0");
      // Trạm Windows bản cũ chưa biết báo hệ điều hành.
      expect(pollSchema.parse({ version: "1.0.0" }).platform).toBe("windows");
    } finally {
      delete process.env.TRAM_IN_DIR;
    }
  });

  it("so phiên bản theo số, không theo chữ", () => {
    expect(newer("1.10.0", "1.9.9")).toBe(true);
    expect(newer("1.0.0", "1.0.0")).toBe(false);
    expect(newer("1.0.0", "1.0.1")).toBe(false);
  });
});
