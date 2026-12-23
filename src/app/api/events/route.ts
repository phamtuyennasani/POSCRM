import { metaFromRequest } from "@/server/auth";
import { findSession } from "@/modules/auth/session";
import { ALL_BRANCHES } from "@/lib/branch-scope";
import { isAdmin } from "@/modules/auth/permissions";
import { ownedBranches } from "@/modules/extensions/branches";
import { subscribe, type ServerEvent } from "@/modules/realtime/bus";
import { errorResponse } from "@/server/api";
import { getSetting } from "@/modules/settings/settings";
import { unauthorized } from "@/lib/errors";

// Đường truyền SSE tới trình duyệt (0.7.1): máy chủ đẩy sự kiện, trang tự cập nhật.
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await findSession(metaFromRequest(req).token);
  if (!user) return errorResponse(unauthorized());
  // Trang Quản lý xem mọi chi nhánh nên nghe mọi nơi chủ quán có quyền; màn bán hàng chỉ nghe nơi mình làm
  const every = isAdmin(user.roleCode) && new URL(req.url).searchParams.get("cn") === ALL_BRANCHES;
  const heard = new Set(every ? (await ownedBranches(user.userId)).map((b) => b.id) : []);
  heard.add(user.branchId);
  const [kitchenScreenEnabled, kitchenPrintEnabled] = await Promise.all([
    getSetting(user.branchId, "kitchen.screenEnabled"),
    getSetting(user.branchId, "kitchen.printEnabled"),
  ]);
  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    start(controller) {
      const send = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };
      send(
        `retry: 2000\nevent: hello\ndata: ${JSON.stringify({ userId: user.userId, branchId: user.branchId, kitchenScreenEnabled, kitchenPrintEnabled, at: new Date().toISOString() })}\n\n`,
      );
      const unsubscribe = subscribe((e: ServerEvent) => {
        const leaves = e.type === "staff.moved" || e.type === "session.revoked";
        if (leaves ? e.branchId !== user.branchId : !heard.has(e.branchId)) return;
        if (e.type === "staff.moved") {
          if (e.data === user.userId || e.data === user.dutyManager?.id) {
            send("event: session-revoked\ndata: {}\n\n");
            cleanup();
            controller.close();
          }
          return;
        }
        if (e.type === "session.revoked") {
          if (e.data === user.sessionId) {
            send("event: session-revoked\ndata: {}\n\n");
            cleanup();
            controller.close();
          }
          return;
        }
        send(`event: message\ndata: ${JSON.stringify(e)}\n\n`);
      });
      // Nhịp tim mỗi 15 giây để kết nối không bị cắt và trình duyệt biết máy chủ còn sống.
      const ping = setInterval(() => send(`: ping ${Date.now()}\n\n`), 15_000);
      cleanup = () => {
        clearInterval(ping);
        unsubscribe();
      };
      req.signal.addEventListener("abort", () => {
        cleanup();
        try {
          controller.close();
        } catch {}
      });
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
