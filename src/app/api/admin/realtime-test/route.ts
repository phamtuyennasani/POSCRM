import { api } from "@/server/api";
import { publish } from "@/modules/realtime/bus";

// Trang thử cập nhật tức thời (0.7.3): bấm ở máy này, máy kia thấy ngay.
export const POST = api({}, async ({ user, meta }) => {
  publish({
    type: "demo.ping",
    branchId: user.branchId,
    data: { from: user.displayName, device: meta.deviceName, sentAt: new Date().toISOString() },
  });
  return { ok: true };
});
