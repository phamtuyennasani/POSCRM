import "server-only";
import { prisma, type Tx } from "@/lib/db";
import { publish } from "@/modules/realtime/bus";
import { badRequest } from "@/lib/errors";
import {
  defaultSettings,
  isSettingKey,
  SETTINGS,
  type SettingKey,
  type SettingValue,
  type SettingsMap,
} from "./registry";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";

/** Đọc toàn bộ cài đặt của chi nhánh, khóa chưa lưu thì lấy giá trị mặc định. */
export async function getSettings(
  branchId: string,
  db: Tx | typeof prisma = prisma,
): Promise<SettingsMap> {
  const rows = await db.setting.findMany({ where: { branchId } });
  const out = defaultSettings() as Record<string, unknown>;
  for (const r of rows) {
    if (!isSettingKey(r.key)) continue;
    const parsed = SETTINGS[r.key].schema.safeParse(r.value);
    if (parsed.success) out[r.key] = parsed.data;
  }
  return out as SettingsMap;
}

export async function getSetting<K extends SettingKey>(
  branchId: string,
  key: K,
  db: Tx | typeof prisma = prisma,
): Promise<SettingValue<K>> {
  const row = await db.setting.findUnique({ where: { branchId_key: { branchId, key } } });
  if (row) {
    const parsed = SETTINGS[key].schema.safeParse(row.value);
    if (parsed.success) return parsed.data as SettingValue<K>;
  }
  return SETTINGS[key].default as SettingValue<K>;
}

/** Lưu nhiều cài đặt một lần, kiểm tra kiểu, ghi nhật ký trước và sau (0.4.2). */
export async function updateSettings(
  actor: AuditActor,
  changes: Record<string, unknown>,
): Promise<SettingsMap> {
  const parsed: Partial<Record<SettingKey, unknown>> = {};
  for (const [key, value] of Object.entries(changes)) {
    if (!isSettingKey(key)) throw badRequest(`Không có cài đặt "${key}"`);
    const r = SETTINGS[key].schema.safeParse(value);
    if (!r.success)
      throw badRequest(
        `${SETTINGS[key].label}: ${r.error.issues[0]?.message ?? "giá trị không hợp lệ"}`,
      );
    parsed[key] = r.data;
  }
  const result = await prisma.$transaction(async (tx) => {
    const current = await getSettings(actor.branchId, tx);
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(parsed) as [SettingKey, unknown][]) {
      if (JSON.stringify(current[key]) === JSON.stringify(value)) continue;
      // Ghi nhật ký theo tên tiếng Việt của cài đặt để người xem đọc được ngay.
      const label = SETTINGS[key].label;
      before[label] = key === "store.logo" ? "(ảnh)" : current[key];
      after[label] = key === "store.logo" ? "(ảnh mới)" : value;
      await tx.setting.upsert({
        where: { branchId_key: { branchId: actor.branchId, key } },
        create: { branchId: actor.branchId, key, value: value as never, updatedBy: actor.userId },
        update: { value: value as never, updatedBy: actor.userId },
      });
    }
    if (Object.keys(after).length > 0) {
      await writeAudit(tx, actor, {
        action: "settings.update",
        entityType: "settings",
        entityLabel: Object.keys(after).join(", "),
        before,
        after,
      });
    }
    const settings = await getSettings(actor.branchId, tx);
    return {
      settings,
      printChanged: current["kitchen.printEnabled"] !== settings["kitchen.printEnabled"],
      screenChanged: current["kitchen.screenEnabled"] !== settings["kitchen.screenEnabled"],
    };
  });
  if (result.screenChanged) {
    publish({
      type: "kitchen.screen",
      branchId: actor.branchId,
      data: { kitchenScreenEnabled: result.settings["kitchen.screenEnabled"] },
    });
  }
  if (result.printChanged) {
    publish({
      type: "kitchen.print",
      branchId: actor.branchId,
      data: { kitchenPrintEnabled: result.settings["kitchen.printEnabled"] },
    });
  }
  return result.settings;
}
