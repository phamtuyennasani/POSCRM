import { labels } from "./schemas";

/** Một dòng cộng của sổ quỹ khi xem nhiều chi nhánh: cùng một loại thu chi, mọi nơi. */
export interface Flow {
  name: string;
  count: number;
  in: number;
  out: number;
}

/** Phiếu tự lập và phiếu trong ca thì người lập đặt tên loại; phiếu máy ghi thì tên có mã chứng từ, gộp theo nguồn. */
const NAMED = new Set(["IN", "OUT", "SHIFT"]);

/** Cộng các phiếu thu chi theo loại, nhiều tiền xếp trước (quyết định 152). */
export function flowsOf(entries: { source: string; category: string; amount: number }[]): Flow[] {
  const out = new Map<string, Flow>();
  for (const e of entries) {
    const name = NAMED.has(e.source) ? e.category.trim() : (labels[e.source] ?? e.category);
    const key = name.toLowerCase();
    const flow = out.get(key) ?? { name, count: 0, in: 0, out: 0 };
    flow.count += 1;
    if (e.amount > 0) flow.in += e.amount;
    else flow.out -= e.amount;
    out.set(key, flow);
  }
  return [...out.values()].sort((a, b) => b.in + b.out - (a.in + a.out));
}
