import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { createCashTransaction } from "@/modules/shifts/shifts";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";

// Phiếu thu, phiếu chi nhanh trong ca (1B.4.3). Kiểm tra dữ liệu ở createCashTransaction.
export const POST = api({ permission: P.PAYMENT }, async ({ req, actor }) =>
  createCashTransaction(actor, await readJson(req, z.unknown()), idempotencyKeyFrom(req)),
);
