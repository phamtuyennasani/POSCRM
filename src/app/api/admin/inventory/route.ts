import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { badRequest, forbidden } from "@/lib/errors";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
import { commandSchema } from "@/modules/inventory/schemas";
import { execute } from "@/modules/inventory/commands";
import { accessFor } from "@/modules/inventory/access";
import { overview, financials, rangeSchema } from "@/modules/inventory/reports";
import { sheetType, template, parseWorkbook, exportProfit } from "@/modules/inventory/excel";
export const POST = api({ permission: P.INVENTORY }, async ({ actor, user, req }) => {
  const key = idempotencyKeyFrom(req);
  if (!key) throw badRequest("Thiếu mã giao dịch");
  const q = new URL(req.url).searchParams;
  if (q.has("excel")) {
    if (Number(req.headers.get("content-length")) > 5100000) throw badRequest("Tệp vượt 5 MB");
    const file = (await req.formData()).get("file");
    if (!(file instanceof File)) throw badRequest("Chọn tệp Excel");
    const d = await parseWorkbook(
      actor.branchId,
      sheetType.parse(q.get("excel")),
      await file.arrayBuffer(),
      q.get("supplier") ?? undefined,
    );
    return execute(actor, d, key, accessFor(user.grants));
  }
  return execute(actor, await readJson(req, commandSchema), key, accessFor(user.grants));
});
export const GET = api({ permission: P.INVENTORY }, async ({ actor, user, req }) => {
  const q = new URL(req.url).searchParams,
    access = accessFor(user.grants);
  const type = q.get("excel");
  let data;
  if (type === "profit") {
    if (!access.finance || !access.export) throw forbidden();
    const d = await overview(actor.branchId, access, rangeSchema.parse(Object.fromEntries(q)));
    data = await exportProfit(d, await financials(actor.branchId, d));
  } else data = await template(actor.branchId, sheetType.parse(type));
  return new Response(data, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": "attachment; filename=" + type + ".xlsx",
      "Cache-Control": "no-store",
    },
  });
});
