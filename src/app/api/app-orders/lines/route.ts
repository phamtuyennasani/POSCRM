import { z } from "zod";
import { api } from "@/server/api";
import { requireFullReport } from "@/server/recon-api";
import { P } from "@/modules/auth/permissions";
import { reconLines } from "@/modules/app-orders/receivables";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const query = z.object({ channelId: z.string().length(26), from: day, to: day });

// Từng đơn, phiếu hoàn của một app trong kỳ (2.7.4).
export const GET = api({ permission: P.REPORT }, async ({ req, user }) => {
  requireFullReport(user);
  const q = query.parse(Object.fromEntries(new URL(req.url).searchParams));
  return reconLines(user.branchId, q.channelId, q.from, q.to);
});
