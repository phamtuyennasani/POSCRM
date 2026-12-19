import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { badRequest, forbidden } from "@/lib/errors";
import { salaries, staffCommand, updateStaff } from "@/modules/staff/service";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
export const GET = api({ permission: P.PAYROLL }, async ({ user }) =>
  salaries(user.branchId, user.grants),
);
export const POST = api({ permission: P.SYSTEM }, async ({ user, req, actor }) => {
  const key = idempotencyKeyFrom(req);
  if (!key) throw badRequest("Thiếu mã thao tác");
  const d = await readJson(req, staffCommand);
  if (d.op === "clock") throw forbidden();
  return updateStaff(actor, d, key, user.grants);
});
