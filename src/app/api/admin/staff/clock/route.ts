import { requireQrAttendance } from "@/modules/staff/clock-config";
import { api, readJson } from "@/server/api";
import { z } from "zod";
import { hasFull, P } from "@/modules/auth/permissions";
import { isLocal } from "@/modules/access/zone";
import { forbidden } from "@/lib/errors";
import { listDevices, decideDevice } from "@/modules/staff/clock-devices";
import { issueClockQr } from "@/modules/staff/clock-token";
const decision = z.object({ id: z.string().length(26), approve: z.boolean() });
export const GET = api({ permission: P.SYSTEM }, async ({ user, req }) => {
  requireQrAttendance();
  if (!isLocal(req) || !hasFull(user.grants, P.SYSTEM)) throw forbidden();
  const data =
    new URL(req.url).searchParams.get("qr") === "1"
      ? issueClockQr(user.branchId)
      : await listDevices(user.branchId);
  return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
});
export const POST = api({ permission: P.SYSTEM }, async ({ user, actor, req }) => {
  requireQrAttendance();
  if (
    !isLocal(req) ||
    !hasFull(user.grants, P.SYSTEM) ||
    !req.headers.get("content-type")?.startsWith("application/json")
  )
    throw forbidden();
  const { id, approve } = await readJson(req, decision);
  return decideDevice(actor, id, approve);
});
