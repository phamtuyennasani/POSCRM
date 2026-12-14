import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { setSoldOut } from "@/modules/menu/products";
import { publish } from "@/modules/realtime/bus";

// Bật tắt hết món tạm thời (1A.4.20, 1A.5.15): thu ngân, bếp hoặc quản lý thực đơn.
export const POST = api<{ id: string }>(
  { anyOf: [P.ORDER, P.KITCHEN, P.MENU] },
  async ({ req, actor, params }) => {
    const { soldOut } = await readJson(req, z.object({ soldOut: z.boolean() }));
    const r = await setSoldOut(actor, params.id, soldOut);
    publish({
      type: "menu.sold_out",
      branchId: actor.branchId,
      data: { productId: params.id, soldOut },
    });
    return r;
  },
);
