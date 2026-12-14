import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { z } from "zod";
import { cancelItem } from "@/modules/orders/orders";
import { versionField } from "@/server/orders-api";

// Lý do, số lượng được kiểm tra trong cancelItem
const body = z.object(versionField).passthrough();

// Hủy món đã gửi bếp (1A.4.15): cần quyền "Hủy món đã gửi bếp" hoặc PIN quản lý (tiêu đề X-Approval)
export const POST = api<{ id: string; itemId: string }>(
  { permission: P.VOID_DISCOUNT },
  async ({ req, actor, params, auth }) => {
    const { version, ...input } = await readJson(req, body);
    return cancelItem(
      actor,
      params.id,
      version ?? null,
      params.itemId,
      input as never,
      auth?.approvedBy ?? null,
    );
  },
);
