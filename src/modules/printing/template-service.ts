import "server-only";
import { prisma, type Tx } from "@/lib/db";
import { badRequest, notFound } from "@/lib/errors";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { getSettings } from "@/modules/settings/settings";
import { newId } from "@/lib/id";
import type { PaperWidth } from "./document";
import type { StoreInfo } from "./docs";
import { renderDoc } from "./render";
import { queuePrint } from "./print-service";
import { browserSlip } from "./receipt-printer";
import { sampleTemplateDoc, type SampleTax } from "./samples";
import {
  resolveTemplateOptions,
  TEMPLATE_DEFAULTS,
  TEMPLATE_INFO,
  TEMPLATE_KINDS,
  TEMPLATE_SCHEMAS,
  type TemplateKind,
  type TemplateOptionsMap,
} from "./templates";

// Lưu, đọc mẫu in theo chi nhánh; xem trước và in thử bằng dữ liệu mẫu (1A.3.4, 1A.3.5).

type Db = Tx | typeof prisma;

export async function getTemplateOptions<K extends TemplateKind>(
  branchId: string,
  kind: K,
  db: Db = prisma,
): Promise<TemplateOptionsMap[K]> {
  const row = await db.printTemplate.findUnique({ where: { branchId_kind: { branchId, kind } } });
  return resolveTemplateOptions(kind, row?.options);
}

export async function listTemplates(branchId: string) {
  const rows = await prisma.printTemplate.findMany({ where: { branchId } });
  return TEMPLATE_KINDS.map((kind) => {
    const row = rows.find((r) => r.kind === kind);
    return {
      kind,
      options: resolveTemplateOptions(kind, row?.options),
      updatedAt: row?.updatedAt.toISOString() ?? null,
    };
  });
}

/** Thông tin quán in ở đầu phiếu, lấy từ Cài đặt chung. */
export async function storeInfo(branchId: string, db: Db = prisma): Promise<StoreInfo> {
  const s = await getSettings(branchId, db);
  return {
    name: s["store.name"],
    address: s["store.address"],
    phone: s["store.phone"],
    taxCode: s["store.taxCode"],
    logo: s["store.logo"] || undefined,
  };
}

async function taxOf(branchId: string): Promise<SampleTax> {
  const s = await getSettings(branchId);
  return { method: s["tax.method"], pricesIncludeTax: s["tax.pricesIncludeTax"] };
}

export function parseKind(raw: string): TemplateKind {
  if (!(TEMPLATE_KINDS as readonly string[]).includes(raw)) throw notFound("Không có mẫu in này");
  return raw as TemplateKind;
}

/** Kiểm tra tùy chọn gửi lên: chỉ nhận các khóa của loại mẫu, khóa thiếu giữ như hiện tại. */
function parseOptions<K extends TemplateKind>(
  kind: K,
  base: TemplateOptionsMap[K],
  input: unknown,
): TemplateOptionsMap[K] {
  const r = TEMPLATE_SCHEMAS[kind]
    .partial()
    .strict()
    .safeParse(input ?? {});
  if (!r.success) {
    const first = r.error.issues[0];
    throw badRequest(
      first
        ? `${first.path.join(".") || "Mẫu in"}: ${first.message}`
        : "Tùy chọn mẫu in không hợp lệ",
    );
  }
  return { ...base, ...r.data } as TemplateOptionsMap[K];
}

export async function saveTemplate<K extends TemplateKind>(
  actor: AuditActor,
  kind: K,
  input: unknown,
): Promise<TemplateOptionsMap[K]> {
  return prisma.$transaction(async (tx) => {
    const current = await getTemplateOptions(actor.branchId, kind, tx);
    const next = parseOptions(kind, current, input);
    const changed = Object.keys(next).filter(
      (k) =>
        JSON.stringify((next as Record<string, unknown>)[k]) !==
        JSON.stringify((current as Record<string, unknown>)[k]),
    );
    await tx.printTemplate.upsert({
      where: { branchId_kind: { branchId: actor.branchId, kind } },
      create: {
        branchId: actor.branchId,
        kind,
        options: next as never,
        updatedBy: actor.userId,
      },
      update: { options: next as never, updatedBy: actor.userId },
    });
    if (changed.length) {
      const pick = (o: unknown) =>
        Object.fromEntries(changed.map((k) => [k, (o as Record<string, unknown>)[k]]));
      await writeAudit(tx, actor, {
        action: "print_template.save",
        entityType: "print_template",
        entityId: kind,
        entityLabel: `Mẫu ${TEMPLATE_INFO[kind].name.toLowerCase()}`,
        before: pick(current),
        after: pick(next),
      });
    }
    return next;
  });
}

/** Đưa mẫu về mặc định ban đầu. */
export async function resetTemplate<K extends TemplateKind>(actor: AuditActor, kind: K) {
  return saveTemplate(actor, kind, TEMPLATE_DEFAULTS[kind]);
}

/** Xem trước (1A.3.5): dựng phiếu mẫu theo tùy chọn đang chỉnh thành ảnh, chưa cần lưu. */
export async function previewTemplate(
  branchId: string,
  kind: TemplateKind,
  input: unknown,
  paper: PaperWidth,
) {
  const options = parseOptions(kind, await getTemplateOptions(branchId, kind), input);
  const doc = sampleTemplateDoc(kind, options, await storeInfo(branchId), await taxOf(branchId));
  const r = await renderDoc(doc, paper);
  return {
    image: `data:image/png;base64,${r.png.toString("base64")}`,
    width: r.width,
    height: r.height,
  };
}

/** In thử mẫu (1A.3.5) bằng dữ liệu mẫu: ra một máy in qua hàng đợi, hoặc trả phiếu cho trình duyệt. */
export async function testPrintTemplate(
  actor: AuditActor,
  kind: TemplateKind,
  input: unknown,
  target: { printerId: string | null; paper: PaperWidth },
) {
  const printer = target.printerId
    ? await prisma.printer.findFirst({
        where: { id: target.printerId, branchId: actor.branchId, deletedAt: null },
      })
    : null;
  if (target.printerId && !printer) throw notFound("Không tìm thấy máy in");
  if (printer && !printer.active) throw badRequest(`Máy in ${printer.name} đang ngừng dùng`);
  const options = parseOptions(kind, await getTemplateOptions(actor.branchId, kind), input);
  const doc = sampleTemplateDoc(
    kind,
    options,
    await storeInfo(actor.branchId),
    await taxOf(actor.branchId),
  );
  const title = `In thử mẫu ${TEMPLATE_INFO[kind].name.toLowerCase()}`;
  if (!printer) {
    const slip = await browserSlip({ ...doc, title }, target.paper);
    await writeAudit(prisma, actor, {
      action: "print.test",
      entityType: "printer",
      entityLabel: "Hộp thoại in của trình duyệt",
      after: { mau: TEMPLATE_INFO[kind].name },
    });
    return { jobId: null, printer: null, file: false, slip };
  }
  const job = await queuePrint({
    branchId: actor.branchId,
    printerId: printer.id,
    doc: { ...doc, title: `${title} · ${printer.name}` },
    dedupeKey: `print:template:${newId()}`,
  });
  await writeAudit(prisma, actor, {
    action: "print.test",
    entityType: "printer",
    entityId: printer.id,
    entityLabel: printer.name,
    after: { mau: TEMPLATE_INFO[kind].name },
  });
  return { jobId: job.id, printer: printer.name, file: printer.host === "file", slip: null };
}
