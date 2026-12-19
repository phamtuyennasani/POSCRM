"use client";
import { useEffect, useState } from "react";
import { formatVnd } from "@/lib/format";
import { quoteTime, elapsedText, second, type Timer, type Span } from "@/modules/extensions/time";
export function useClock() {
  const [now, set] = useState(0);
  useEffect(() => {
    const tick = () => set(second(new Date()));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}
export function ClockReadout({
  timer,
}: {
  timer: { policy: Timer; spans: Span[]; running: boolean };
}) {
  const now = useClock();
  if (!now) return null;
  const q = quoteTime(timer.policy, timer.spans, now);
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-1 tabular-nums">
      <strong className="text-lg">{elapsedText(q.elapsed)}</strong>
      <span>
        {timer.running ? "Tạm tính" : "Đã dừng"} · {formatVnd(q.total)}
      </span>
    </div>
  );
}
