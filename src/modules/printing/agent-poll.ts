import "server-only";
import { z } from "zod";
import { subscribe } from "@/modules/realtime/bus";
import { agentSeen, authAgent, wantsScan } from "./agents";
import { currentRelease, platformSchema } from "./agent-release";
import { reconcile, takeTickets, type PrintTicket } from "./delivery";

// Trạm in hỏi việc (8B.3): có phiếu thì trả ngay, chưa có thì giữ kết nối tới 20 giây. Trạm tự gọi ra nên
// bộ phát wifi của quán không phải mở cổng nào.

export const POLL_MS = 20_000;

export const pollSchema = z.object({
  version: z.string().max(40).default(""),
  platform: platformSchema,
  /** Mã các phiếu trạm đang in hoặc đã in mà chưa báo được. */
  holding: z.array(z.string().max(40)).max(500).default([]),
  /** Trạm đang tìm máy in: không nhắc lại, nếu không trạm sẽ hỏi liên tục. */
  scanning: z.boolean().default(false),
});

// Mỗi trạm chỉ một kết nối chờ: kết nối mới tới thì kết nối cũ (có thể đã đứt) không nhận phiếu nữa.
const g = globalThis as unknown as { __poscrmAgentPolls?: Map<string, symbol> };
const polls = (g.__poscrmAgentPolls ??= new Map());

/** Chờ tới khi chi nhánh có việc mới, hết giờ, hoặc trạm ngắt kết nối. */
function bell(branchId: string, signal: AbortSignal) {
  let rang = false;
  let wake = () => {};
  const ring = () => {
    rang = true;
    wake();
  };
  const off = subscribe((e) => {
    if (e.branchId === branchId && (e.type === "queue.changed" || e.type === "agent.changed"))
      ring();
  });
  signal.addEventListener("abort", ring);
  return {
    async wait(ms: number) {
      if (!rang)
        await new Promise<void>((done) => {
          const timer = setTimeout(done, ms);
          wake = () => {
            clearTimeout(timer);
            done();
          };
        });
      rang = false;
      wake = () => {};
    },
    close() {
      off();
      signal.removeEventListener("abort", ring);
    },
  };
}

export async function pollForAgent(req: Request, input: z.infer<typeof pollSchema>, ms = POLL_MS) {
  const started = new Date();
  let agent = await authAgent(req);
  const turn = Symbol();
  polls.set(agent.id, turn);
  const listen = bell(agent.branchId, req.signal);
  let tickets: PrintTicket[] = [];
  let scan = false;
  try {
    await agentSeen(agent, input);
    await reconcile(agent, input.holding, started);
    for (;;) {
      if (req.signal.aborted || polls.get(agent.id) !== turn) break;
      tickets = await takeTickets(agent);
      scan = !input.scanning && wantsScan(agent);
      const left = started.getTime() + ms - Date.now();
      if (tickets.length || scan || left <= 0) break;
      await listen.wait(left);
      agent = await authAgent(req); // trạm vừa bị gỡ thì dừng ngay
    }
  } finally {
    listen.close();
    if (polls.get(agent.id) === turn) polls.delete(agent.id);
  }
  return {
    tickets,
    scan,
    agent: agent.name,
    branch: agent.branch.name,
    release: await currentRelease(input.platform),
  };
}
