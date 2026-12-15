import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { setSoldOut } from "@/modules/menu/products";
import { publish } from "@/modules/realtime/bus";
import { soldOutSchema } from "@/modules/kitchen/shared";

// Bật tắt hết món tạm thời (1A.4.20, 1A.5.15, 2.3.6): thu ngân, bếp hoặc quản lý thực đơn.
// Bếp chọn tự mở lại đầu ngày mới hoặc giữ tới khi mở lại (quyết định 62).
export const POST = api<{ id: string }>(
  { anyOf: [P.ORDER, P.KITCHEN, P.MENU] },
  async ({ req, actor, params }) => {
    const { soldOut, until } = await readJson(req, soldOutSchema);
    const r = await setSoldOut(actor, params.id, soldOut, until);
    publish({
      type: "menu.sold_out",
      branchId: actor.branchId,
      data: { productId: params.id, soldOut },
    });
    return r;
  },
);
