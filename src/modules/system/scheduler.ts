import { purgeClockPhotos } from "@/modules/staff/clock-photo";
import { syncLocal } from "@/modules/extensions/hub";
import { reportOnSchedule } from "@/modules/extensions/assistant";
import { dailyMessages } from "@/modules/messages/service";
import "server-only";
import { prisma } from "@/lib/db";
import { businessDay } from "@/lib/business-day";
import { enqueue } from "@/modules/queue/queue";
import { getSettings } from "@/modules/settings/settings";
import { sweepDeliveries } from "@/modules/printing/delivery";

// Lịch chạy đơn giản trong máy chủ: mỗi phút kiểm tra việc cần làm theo giờ.
// Hiện có: sao lưu mỗi đêm sau giờ cắt ngày (1B.7.1); máy tắt qua đêm thì sao lưu ngay khi bật lại.
// Sao lưu sau kết ca tạo ở closeShift.

const g = globalThis as unknown as { __poscrmScheduler?: NodeJS.Timeout };
let sweeping = false;

async function everyMinute() {
  await purgeClockPhotos().catch(() => console.error("[chấm công] chưa dọn được ảnh hết hạn"));
  const branches = await prisma.branch.findMany({ where: { active: true, deletedAt: null } });
  for (const b of branches) {
    const s = await getSettings(b.id);
    const day = businessDay(new Date(), s["day.cutoff"], s["day.timezone"]);
    // Sao lưu đêm: một lần cho mỗi ngày bán hàng, chạy ngay sau giờ cắt ngày.
    await enqueue({
      branchId: b.id,
      type: "backup",
      payload: { reason: "dem" },
      label: `Sao lưu đêm · ngày ${day}`,
      dedupeKey: `backup:nightly:${b.id}:${day}`,
      maxAttempts: 5,
    });
    await prisma.qrOrderRequest.updateMany({
      where: { branchId: b.id, status: "PENDING", expiresAt: { lte: new Date() } },
      data: { status: "EXPIRED" },
    });
    await prisma.guestForm.updateMany({
      where: { branchId: b.id, status: "PENDING", expiresAt: { lte: new Date() } },
      data: { status: "EXPIRED" },
    });
    await syncLocal(b.id, undefined, day).catch(() =>
      console.error("[lịch chạy] đồng bộ nội bộ sẽ thử lại"),
    );
    await reportOnSchedule(b.id, day).catch(() =>
      console.error("[lịch chạy] không tạo được báo cáo nội bộ"),
    );
    await dailyMessages(b.id, day).catch(() =>
      console.error("[lịch chạy] không thể xếp tin báo cáo"),
    );
  }
}

export function startScheduler() {
  if (g.__poscrmScheduler) return;
  const run = () => everyMinute().catch((e) => console.error("[lịch chạy] lỗi", e));
  g.__poscrmScheduler = setInterval(run, 60_000);
  // Trạm in (8B): lượt trước chưa xong thì bỏ lượt này.
  setInterval(() => {
    if (sweeping) return;
    sweeping = true;
    sweepDeliveries()
      .catch((e) => console.error("[trạm in] lỗi khi dọn phiếu", e))
      .finally(() => (sweeping = false));
  }, 5_000);
  setTimeout(run, 10_000);
}
