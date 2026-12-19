import "server-only";
import { z } from "zod";
import { prisma, type Tx } from "@/lib/db";
import { badRequest } from "@/lib/errors";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { runIdempotent } from "@/modules/system/idempotency";
import { publish } from "@/modules/realtime/bus";
import { SUPPORTED_LANGS } from "@/lib/display-text";
async function sources(db: Tx, branchId: string) {
  const where = { branchId, deletedAt: null },
    select = { id: true, name: true };
  const [food, groups, mods, tops, notes, sizes] = await Promise.all([
    db.product.findMany({
      where,
      select: { ...select, description: true },
      orderBy: { name: "asc" },
    }),
    db.category.findMany({ where, select }),
    db.modifierGroup.findMany({ where, select }),
    db.modifier.findMany({ where: { group: where, deletedAt: null }, select }),
    db.noteTemplate.findMany({ where: { group: where }, select: { id: true, text: true } }),
    db.productVariant.findMany({ where: { product: where, deletedAt: null }, select }),
  ]);
  function list(label: string, rows: { id: string; name: string; description?: string | null }[]) {
    return rows.map((r) => ({ ...r, label }));
  }
  return [
    ...list("Món", food),
    ...list("Nhóm", groups),
    ...list("Nhóm topping", mods),
    ...list("Topping", tops),
    ...list(
      "Ghi chú",
      notes.map((n) => ({ id: n.id, name: n.text })),
    ),
    ...list("Cỡ", sizes),
  ];
}
const setting = (branchId: string) => ({ branchId, name: "receiptLang" });
async function receiptLanguage(branchId: string) {
  const row = await prisma.extensionSetting.findUnique({
    where: { branchId_name: setting(branchId) },
  });
  return row ? String(row.value) : "vi";
}
export async function translations(branchId: string) {
  const [rows, entries, receipt] = await Promise.all([
    sources(prisma, branchId),
    prisma.translation.findMany({ where: { branchId } }),
    receiptLanguage(branchId),
  ]);
  return { rows, entries, receipt };
}
export const translationSchema = z.object({
  lang: z.enum(SUPPORTED_LANGS),
  targetId: z.string().length(26).optional(),
  name: z.string().trim().max(300).default(""),
  description: z.string().trim().max(3000).default(""),
});
export async function saveTranslation(
  a: AuditActor,
  d: z.infer<typeof translationSchema>,
  key: string | null,
) {
  const { branchId } = a,
    { targetId, lang, name, description } = d;
  const saved = await runIdempotent(key, a, "translation.save", d, async (tx) => {
    if (!targetId) {
      const id = setting(branchId);
      await tx.extensionSetting.upsert({
        where: { branchId_name: id },
        create: { ...id, value: lang },
        update: { value: lang },
      });
    } else {
      if (lang === "vi" || !(await sources(tx, branchId)).some((r) => r.id === targetId))
        throw badRequest("Không tìm thấy nội dung cần dịch");
      const where = { branchId, targetId, lang };
      if (!name && !description) await tx.translation.deleteMany({ where });
      else
        await tx.translation.upsert({
          where: { branchId_targetId_lang: where },
          create: { ...where, name, description },
          update: { name, description },
        });
    }
    await writeAudit(tx, a, {
      action: "translation.save",
      entityType: "translation",
      entityId: targetId ?? branchId,
      after: d,
    });
    return { lang };
  });
  publish({ branchId, type: "menu.changed" });
  return saved;
}
export async function dictionary(branchId: string, ids?: string[], lang?: string) {
  const entries = await prisma.translation.findMany({
    where: { branchId, ...(ids ? { targetId: { in: ids } } : {}), lang },
    select: { lang: true, targetId: true, name: true, description: true },
  });
  const map: Record<string, Record<string, { name: string; description: string | null }>> = {};
  for (const e of entries)
    (map[e.targetId] ??= {})[e.lang] = { name: e.name, description: e.description };
  return map;
}
export async function printedNames(
  branchId: string,
  items: { productId: string | null; variantId: string | null }[],
) {
  const lang = await receiptLanguage(branchId);
  if (lang === "vi") return () => undefined;
  const dict = await dictionary(
    branchId,
    items.flatMap((i) => [i.productId, i.variantId].filter((x): x is string => !!x)),
    lang,
  );
  return (i: { productId: string | null; variantId: string | null }) => {
    const name = i.productId && dict[i.productId]?.[lang]?.name,
      size = i.variantId && dict[i.variantId]?.[lang]?.name;
    return name ? name + (size ? " (" + size + ")" : "") : undefined;
  };
}
