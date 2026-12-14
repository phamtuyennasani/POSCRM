import "server-only";
import { EventEmitter } from "node:events";

// Bộ phát sự kiện trong máy chủ (0.7.1). Một máy chủ tại quán nên dùng bộ phát trong bộ nhớ là đủ.
// Các trang đang mở nhận sự kiện qua SSE ở /api/events.

export interface ServerEvent {
  type: string; // ví dụ "order.updated", "queue.changed", "demo.ping"
  branchId: string;
  data?: unknown;
  at?: string;
}

const g = globalThis as unknown as { __poscrmBus?: EventEmitter };
const bus = g.__poscrmBus ?? new EventEmitter();
bus.setMaxListeners(500);
g.__poscrmBus = bus;

export function publish(event: ServerEvent) {
  bus.emit("event", { ...event, at: event.at ?? new Date().toISOString() });
}

export function subscribe(listener: (e: ServerEvent) => void): () => void {
  bus.on("event", listener);
  return () => bus.off("event", listener);
}

export function listenerCount() {
  return bus.listenerCount("event");
}
