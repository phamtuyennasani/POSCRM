import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { setItemPrice } from "@/modules/orders/discounts";
import { versionField } from "@/server/orders-api";

const body = z.object(versionField).passthrough();

// Sửa giá món tại thu ngân (1B.2.2): { unitPrice, reason }. Cần quyền sửa giá hoặc PIN quản lý.
export const POST = api<{ id: string; itemId: string }>(
  { permission: P.PRICE_EDIT },
  async ({ req, actor, params, auth }) => {
    const { version, ...input } = await readJson(req, body);
    return setItemPrice(
      actor,
      params.id,
      version ?? null,
      params.itemId,
      input as never,
      auth?.approvedBy ?? null,
    );
  },
);
