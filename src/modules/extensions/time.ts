import { localParts } from "@/lib/business-day";
import { mulRatio } from "@/lib/money";
import { z } from "zod";
const amount = z.int().min(0).max(100000000);
const id = z.string().length(26);
export const clockConfig = z
  .object({
    kind: z.literal("TIMED"),
    block: z.int().min(1).max(1440).default(15),
    hourly: amount,
    free: z.int().min(0).max(10080).default(0),
    bands: z
      .array(z.object({ at: z.int().min(0).max(1439), hourly: amount }))
      .max(24)
      .default([]),
  })
  .refine(
    (d) => new Set(d.bands.map((b) => b.at)).size === d.bands.length,
    "Hai mức giá trùng giờ bắt đầu",
  );
export const buffetConfig = z
  .object({
    kind: z.literal("BUFFET_TICKET"),
    minutes: z.int().min(1).max(1440),
    limits: z
      .array(z.object({ categoryId: id, limit: z.int().min(1).max(500) }))
      .min(1)
      .max(80),
  })
  .refine(
    (d) => new Set(d.limits.map((b) => b.categoryId)).size === d.limits.length,
    "Nhóm món bị lặp",
  );
export const serviceConfig = z.discriminatedUnion("kind", [clockConfig, buffetConfig]);
export type Buffet = z.infer<typeof buffetConfig>;
export type Timer = z.infer<typeof clockConfig> & { base: number; zone: string };
export type Span = { start: number; end: number | null };
export type Segment = {
  start: number;
  end: number;
  seconds: number;
  billedSeconds: number;
  hourly: number;
  amount: number;
};
export const second = (date: Date) => Math.floor(date.getTime() / 1000);
export const fromSec = (t: number) => new Date(t * 1000);
export function effectiveRate(policy: Timer, at: number) {
  const p = localParts(fromSec(at), policy.zone);
  const tick = (p.hour * 60 + p.minute) * 60 + p.second;
  const sorted = [...policy.bands].sort((a, b) => a.at - b.at);
  const rate = sorted.filter((b) => b.at * 60 <= tick).at(-1)?.hourly ?? policy.hourly;
  return { rate, next: at + ((sorted.find((b) => b.at * 60 > tick)?.at ?? 1440) * 60 - tick) };
}
// Khoảng [vào, ra), khấu trừ phút tặng một lần và làm tròn một lần trên tổng thời gian tính phí.
export function quoteTime(policy: Timer, spans: Span[], now: number) {
  let free = policy.free * 60,
    elapsed = 0,
    charged = 0;
  const segments: Segment[] = [];
  for (const span of spans) {
    let t = span.start;
    const end = span.end ?? now;
    while (t < end) {
      const { rate, next } = effectiveRate(policy, t);
      const until = Math.min(end, next),
        seconds = until - t,
        skip = Math.min(seconds, free);
      free -= skip;
      elapsed += seconds;
      charged += seconds - skip;
      segments.push({
        start: t,
        end: until,
        seconds,
        billedSeconds: seconds - skip,
        hourly: rate,
        amount: 0,
      });
      t = until;
    }
  }
  const unit = policy.block * 60,
    billed = Math.ceil(charged / unit) * unit;
  const last = segments.at(-1);
  if (last) last.billedSeconds += billed - charged;
  let fee = 0;
  // Làm tròn số tiền lũy kế để việc dừng rồi tiếp tục không làm lệch một đồng.
  let numerator = 0;
  for (const x of segments) {
    numerator += x.hourly * x.billedSeconds;
    const cumulative = mulRatio(numerator, 1, 3600);
    x.amount = cumulative - fee;
    fee = cumulative;
  }
  return { elapsed, billed, fee, total: policy.base + fee, segments };
}
export function elapsedText(s: number) {
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
