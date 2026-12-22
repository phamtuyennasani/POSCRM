import "server-only";
import { stat } from "node:fs/promises";
import { prisma } from "@/lib/db";
import { formatDateTime } from "@/lib/format";
import { getSettings } from "@/modules/settings/settings";
import { shopOrigin } from "@/modules/access/zone";
import { einvoiceCounts } from "@/modules/einvoice/admin";

// Cảnh báo hệ thống cho người có quyền hệ thống (1B.7.1, KE-HOACH 5.10):
// sao lưu lỗi, lâu chưa có bản mới, không thấy ổ cứng ngoài.

export type AlertLevel = "error" | "warn";
export interface SystemAlert {
  key: string;
  level: AlertLevel;
  text: string;
  href: string;
}

/** Quá số giờ này không có bản sao lưu mới thì báo (sao lưu đêm lỡ một lần vẫn còn trong hạn). */
export const BACKUP_STALE_HOURS = 30;

function short(text: string | null) {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  return t.length > 160 ? `${t.slice(0, 160)}…` : t;
}

/**
 * Bản sao lưu ngoài VPS (8A.6). Chạy trên tên miền mà chưa khai báo thì cũng báo, vì hỏng VPS là mất cả
 * dữ liệu lẫn mọi bản sao lưu nằm trên đó.
 */
async function offsiteStatus(branchId: string, tz: string, now: Date) {
  const href = "/quan-ly/he-thong?tab=sao-luu";
  const on = !!process.env.BACKUP_REMOTE?.trim();
  const alerts: SystemAlert[] = [];
  if (!on) {
    if (shopOrigin())
      alerts.push({
        key: "backup.offsite",
        level: "error",
        text: "Chưa có nơi lưu bản sao ngoài VPS. Hỏng VPS là mất hết dữ liệu.",
        href,
      });
    return { on, lastOkAt: null, count: null, alerts };
  }
  const where = { branchId, type: "backup.offsite" };
  const [ok, last] = await Promise.all([
    prisma.outboxJob.findFirst({
      where: { ...where, status: "DONE" },
      orderBy: { finishedAt: "desc" },
    }),
    prisma.outboxJob.findFirst({
      where: { ...where, status: { in: ["DONE", "FAILED"] } },
      orderBy: { finishedAt: "desc" },
    }),
  ]);
  const lastOkAt = ok?.finishedAt ?? null;
  const late = !lastOkAt || now.getTime() - lastOkAt.getTime() > BACKUP_STALE_HOURS * 3_600_000;
  if (last?.status === "FAILED")
    alerts.push({
      key: "backup.offsite",
      level: "error",
      text: `Chưa gửi được bản sao lưu ra ngoài VPS: ${short(last.lastError)}`,
      href,
    });
  else if (late)
    alerts.push({
      key: "backup.offsite",
      level: "warn",
      text: lastOkAt
        ? `Đã hơn ${BACKUP_STALE_HOURS} giờ chưa gửi bản sao lưu ra ngoài VPS (lần gần nhất ${formatDateTime(lastOkAt, tz)}).`
        : "Chưa gửi bản sao lưu nào ra ngoài VPS. Bấm Sao lưu ngay để kiểm tra.",
      href,
    });
  return { on, lastOkAt, count: (ok?.result as { count?: number } | null)?.count ?? null, alerts };
}

export async function backupStatus(branchId: string, now = new Date()) {
  const s = await getSettings(branchId);
  const tz = s["day.timezone"];
  const [lastFinished, lastCopy, lastOk, retrying] = await Promise.all([
    prisma.outboxJob.findFirst({
      where: { branchId, type: "backup", status: { in: ["DONE", "FAILED"] } },
      orderBy: { finishedAt: "desc" },
    }),
    prisma.outboxJob.findFirst({
      where: { branchId, type: "backup.copy", status: { in: ["DONE", "FAILED"] } },
      orderBy: { finishedAt: "desc" },
    }),
    prisma.outboxJob.findFirst({
      where: { branchId, type: "backup", status: "DONE" },
      orderBy: { finishedAt: "desc" },
    }),
    prisma.outboxJob.findFirst({
      where: { branchId, type: { in: ["backup", "backup.copy"] }, status: "RETRYING" },
      orderBy: { updatedAt: "desc" },
    }),
  ]);
  const offsite = await offsiteStatus(branchId, tz, now);
  const ext = s["backup.externalDir"];
  const externalPresent = ext ? !!(await stat(ext).catch(() => null))?.isDirectory() : null;
  const alerts: SystemAlert[] = [];
  const href = "/quan-ly/he-thong?tab=sao-luu";
  if (lastFinished?.status === "FAILED") {
    alerts.push({
      key: "backup.failed",
      level: "error",
      text: `Sao lưu lúc ${formatDateTime(lastFinished.finishedAt ?? lastFinished.updatedAt, tz)} bị lỗi: ${short(lastFinished.lastError)}`,
      href,
    });
  }
  if (ext && lastCopy?.status === "FAILED") {
    alerts.push({
      key: "backup.copy",
      level: "error",
      text: `Chưa chép được bản sao lưu ra ổ cứng ngoài: ${short(lastCopy.lastError)}. Cắm ổ rồi bấm Chạy lại.`,
      href,
    });
  } else if (ext && externalPresent === false) {
    alerts.push({
      key: "backup.external",
      level: "warn",
      text: `Không thấy ổ cứng ngoài (${ext}). Bản sao lưu vẫn lưu trên máy chủ, cắm ổ để chép ra ngoài.`,
      href,
    });
  }
  if (retrying && alerts.length === 0) {
    alerts.push({
      key: "backup.retrying",
      level: "warn",
      text: `Sao lưu đang thử lại: ${short(retrying.lastError)}`,
      href,
    });
  }
  const lastOkAt = lastOk?.finishedAt ?? null;
  if (!lastOkAt) {
    alerts.push({ key: "backup.none", level: "warn", text: "Chưa có bản sao lưu nào.", href });
  } else if (now.getTime() - lastOkAt.getTime() > BACKUP_STALE_HOURS * 3_600_000) {
    alerts.push({
      key: "backup.stale",
      level: "warn",
      text: `Đã hơn ${BACKUP_STALE_HOURS} giờ chưa có bản sao lưu mới (bản gần nhất lúc ${formatDateTime(lastOkAt, tz)}).`,
      href,
    });
  }
  alerts.push(...offsite.alerts);
  return {
    offsite: { on: offsite.on, lastOkAt: offsite.lastOkAt, count: offsite.count },
    lastOkAt,
    lastOkFile: (lastOk?.result as { file?: string } | null)?.file ?? null,
    externalDir: ext || null,
    externalPresent,
    alerts,
  };
}

/** Hóa đơn điện tử lỗi dữ liệu, quá hạn, sắp quá hạn gửi, đang mất kết nối (2.1.6, 2.1.9). */
export async function einvoiceAlerts(branchId: string, now = new Date()): Promise<SystemAlert[]> {
  const c = await einvoiceCounts(branchId, now);
  if (!c.enabled) return [];
  const tz = (await getSettings(branchId))["day.timezone"];
  const href = "/quan-ly/hoa-don-dien-tu";
  const out: SystemAlert[] = [];
  if (c.failed)
    out.push({
      key: "einvoice.failed",
      level: "error",
      text: `${c.failed} hóa đơn điện tử lỗi dữ liệu, cần sửa rồi phát hành lại.`,
      href,
    });
  if (c.overdue)
    out.push({
      key: "einvoice.overdue",
      level: "error",
      text: `${c.overdue} hóa đơn điện tử đã quá hạn gửi cơ quan thuế.`,
      href,
    });
  if (c.soon)
    out.push({
      key: "einvoice.soon",
      level: "warn",
      text: `${c.soon} hóa đơn điện tử sắp quá hạn gửi.`,
      href,
    });
  if (c.outageSince)
    out.push({
      key: "einvoice.outage",
      level: "warn",
      text: `Mất kết nối nhà cung cấp hóa đơn điện tử từ ${formatDateTime(c.outageSince, tz)}. Hóa đơn vẫn bán và in bình thường, tự gửi khi có mạng.`,
      href,
    });
  return out;
}

export async function systemAlerts(branchId: string): Promise<SystemAlert[]> {
  const [b, e] = await Promise.all([backupStatus(branchId), einvoiceAlerts(branchId)]);
  return [...e, ...b.alerts].sort((x, y) =>
    x.level === y.level ? 0 : x.level === "error" ? -1 : 1,
  );
}
