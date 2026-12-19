import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { badRequest, forbidden } from "@/lib/errors";
import { searchKey } from "@/lib/text";
import { salesAnalysis } from "@/modules/reports/analysis";
import { today } from "@/modules/reports/sales";
import { addDays } from "@/modules/reports/shared";
import { range } from "@/modules/inventory/reports";
import { localParts } from "@/lib/business-day";
import { getSettings } from "@/modules/settings/settings";
import { type AuditActor, writeAudit } from "@/modules/audit/audit";
import { runIdempotent } from "@/modules/system/idempotency";

type Viewer = { branchId: string; userId: string; roleCode: string | null };
const owner = (u: Viewer) => {
  if (u.roleCode !== "OWNER") throw forbidden("Chỉ chủ quán được hỏi số liệu");
};
const topics = {
  revenue: "Doanh thu",
  guests: "Lượt khách",
  receipts: "Hóa đơn",
  refunds: "Hoàn tiền",
  remain: "Sau hoàn, phí và hoa hồng",
  itemsAmount: "Tiền hàng",
  best: "Món bán nhiều nhất",
  sales: "Món theo doanh số",
  stock: "Giá trị tồn kho",
  waste: "Giá trị hao hụt",
};
export const question = z.object({
  text: z.string().trim().min(2).max(240),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});
export const program = z.object({
  frequency: z.enum(["off", "daily", "weekly"]),
  hour: z.int().min(0).max(23),
  budget: z.int().min(0).max(1000000000),
});
export type Snapshot = {
  topic: keyof typeof topics;
  label: string;
  unit: string;
  from: string;
  to: string;
  total: number;
  rows: { label: string; value: number }[];
};
export function interpret(d: z.infer<typeof question>, day: string) {
  const q = searchKey(d.text);
  if (
    /\b(xoa|sua|tao|doi|huy|cap nhat|ghi|chuyen|gui|them|mat khau|dia chi|dien thoai|ten khach|danh sach khach|sql)\b/.test(
      q,
    )
  )
    throw badRequest("Chỉ hỗ trợ câu hỏi về số liệu tổng hợp");
  let from = d.from ?? d.to ?? day,
    to = d.to ?? d.from ?? day;
  const recent = q.match(/(\d{1,3}) ngay (qua|gan|vua)/);
  if (q.includes("hom qua")) from = to = addDays(day, -1);
  else if (q.includes("hom nay")) from = to = day;
  else if (recent && Number(recent[1])) {
    to = day;
    from = addDays(day, 1 - Number(recent[1]));
  } else if (q.includes("thang nay")) {
    from = day.slice(0, 8) + "01";
    to = day;
  } else if (q.includes("thang truoc")) {
    to = addDays(day.slice(0, 8) + "01", -1);
    from = to.slice(0, 8) + "01";
  } else if (q.includes("tuan nay") || q.includes("tuan truoc")) {
    const start = addDays(day, -((new Date(day).getUTCDay() + 6) % 7));
    const old = q.includes("tuan truoc");
    from = old ? addDays(start, -7) : start;
    to = old ? addDays(start, -1) : day;
  }
  range({ from, to });
  const topic: keyof typeof topics | null = /hao hut|hao phi/.test(q)
    ? "waste"
    : /ton kho|gia tri kho/.test(q)
      ? "stock"
      : /tien hang|tien mon/.test(q)
        ? "itemsAmount"
        : /\bmon\b/.test(q)
          ? /doanh so|doanh thu|tien/.test(q)
            ? "sales"
            : "best"
          : /khach/.test(q)
            ? "guests"
            : /hoa don|so don|bao nhieu don/.test(q)
              ? "receipts"
              : /con lai|sau phi|sau hoan/.test(q)
                ? "remain"
                : /hoan/.test(q)
                  ? "refunds"
                  : /doanh thu|doanh so|ban duoc bao nhieu|tong thu/.test(q)
                    ? "revenue"
                    : null;
  if (!topic)
    throw badRequest("Hãy hỏi về doanh thu, món, lượt khách, hóa đơn, hoàn tiền hoặc tồn kho.");
  return { from, to, topic };
}
// Bộ đọc chỉ nhận mã chỉ tiêu cố định và kỳ đã kiểm tra. Không thực thi câu lệnh do người dùng nhập.
export async function readTotals(u: Viewer, d: z.infer<typeof question>): Promise<Snapshot> {
  owner(u);
  const { branchId } = u,
    { topic, from, to } = interpret(d, await today(branchId));
  const meta = { topic, from, to, label: topics[topic], unit: "đ" };
  if (topic === "stock" || topic === "waste") {
    const rows = await prisma.stockMovement.groupBy({
      by: ["ingredientId"],
      where: {
        branchId,
        businessDay: topic === "stock" ? { lte: to } : { gte: from, lte: to },
        ...(topic === "waste" ? { kind: { in: ["WASTE", "CANCEL", "CHECK"] } } : {}),
      },
      _sum: { value: true },
    });
    const ids = await prisma.ingredient.findMany({
      where: { branchId, id: { in: rows.map((r) => r.ingredientId) } },
      select: { id: true, name: true },
    });
    const list = rows
      .map((r) => ({
        label: ids.find((i) => i.id === r.ingredientId)?.name ?? "Nguyên liệu",
        value: Number(r._sum.value) * (topic === "stock" ? 1 : -1),
      }))
      .sort((a, b) => b.value - a.value);
    return { ...meta, total: list.reduce((a, r) => a + r.value, 0), rows: list.slice(0, 10) };
  }
  const s = await salesAnalysis(branchId, { from, to });
  if (topic === "sales" || topic === "best") {
    const rows = s.items
      .map((i) => ({ label: i.name, value: topic === "sales" ? i.amount : i.qty / 1000 }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 10);
    return {
      ...meta,
      label: meta.label + (rows.length ? " · " + rows[0].label : ""),
      unit: topic === "sales" ? "đ" : "đơn vị",
      total: rows[0]?.value ?? 0,
      rows,
    };
  }
  const rows =
    topic === "remain"
      ? s.channels.map((c) => ({ label: c.label, value: c.remain }))
      : topic === "itemsAmount"
        ? s.items.slice(0, 10).map((i) => ({ label: i.name, value: i.amount }))
        : s.byDay.map((r) => ({ label: r.key, value: r[topic] }));
  return {
    ...meta,
    total: s.total[topic],
    unit: topic === "guests" ? "lượt" : topic === "receipts" ? "hóa đơn" : "đ",
    rows,
  };
}
const keyOf = (branchId: string, name = "assistant") => ({ branchId, name });
async function schedule(branchId: string) {
  const config = await prisma.extensionSetting.findUnique({
    where: { branchId_name: keyOf(branchId) },
  });
  return config
    ? program.parse(config.value)
    : program.parse({ frequency: "off", hour: 8, budget: 0 });
}
export async function changeSchedule(
  a: AuditActor,
  u: Viewer,
  d: z.infer<typeof program>,
  key: string | null,
) {
  owner(u);
  return runIdempotent(key, a, "assistant.schedule", d, async (tx) => {
    const id = keyOf(u.branchId);
    await tx.extensionSetting.upsert({
      where: { branchId_name: id },
      create: { ...id, value: d },
      update: { value: d },
    });
    await writeAudit(tx, a, {
      action: "assistant.schedule",
      entityType: "branch",
      entityId: u.branchId,
      after: d,
    });
    return { saved: true };
  });
}
export async function ask(u: Viewer, d: z.infer<typeof question>) {
  const data = await readTotals(u, d);
  await prisma.assistantConversation.create({
    data: {
      userId: u.userId,
      branchId: u.branchId,
      topic: data.topic,
      dateFrom: data.from,
      dateTo: data.to,
      cost: 0,
    },
  });
  return data;
}
export async function assistantDesk(u: Viewer) {
  owner(u);
  const { branchId } = u,
    day = await today(branchId);
  const [config, month, last] = await Promise.all([
    schedule(branchId),
    prisma.assistantConversation.aggregate({
      where: { branchId, createdAt: { gte: new Date(day.slice(0, 8) + "01T00:00:00+07:00") } },
      _sum: { cost: true },
      _count: true,
    }),
    prisma.extensionSetting.findUnique({
      where: { branchId_name: keyOf(branchId, "assistantLast") },
    }),
  ]);
  const cost = month._sum.cost ?? 0;
  return {
    day,
    config,
    cost,
    queries: month._count,
    warning: !!config.budget && cost * 10 >= 8 * config.budget,
    last: last ? (last.value as unknown as Snapshot) : null,
  };
}
export async function reportOnSchedule(branchId: string, day: string, now = new Date()) {
  const config = await schedule(branchId);
  if (config.frequency === "off") return;
  const p = localParts(now, (await getSettings(branchId))["day.timezone"]);
  if (p.hour < config.hour) return;
  const end = addDays(
    day,
    config.frequency === "weekly" ? -((new Date(day).getUTCDay() + 6) % 7) - 1 : -1,
  );
  const id = keyOf(branchId, "assistantLast");
  const prev = await prisma.extensionSetting.findUnique({ where: { branchId_name: id } });
  const from = config.frequency === "weekly" ? addDays(end, -6) : end;
  if (
    prev &&
    (prev.value as unknown as Snapshot).to === end &&
    (prev.value as unknown as Snapshot).from === from
  )
    return;
  const report = await salesAnalysis(branchId, { from, to: end });
  const value = {
    topic: "revenue",
    label: "Doanh thu định kỳ",
    unit: "đ",
    from,
    to: end,
    total: report.total.revenue,
    rows: report.byDay.map((r) => ({ label: r.key, value: r.revenue })),
  };
  await prisma.extensionSetting.upsert({
    where: { branchId_name: id },
    create: { ...id, value },
    update: { value },
  });
}
