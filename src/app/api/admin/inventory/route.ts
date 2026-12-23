import { mapLimit } from "@/lib/map-limit";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { badRequest, forbidden } from "@/lib/errors";
import { idempotencyKeyFrom } from "@/modules/system/idempotency";
import { commandSchema } from "@/modules/inventory/schemas";
import { execute } from "@/modules/inventory/commands";
import { accessFor } from "@/modules/inventory/access";
import { overview, financials, rangeSchema } from "@/modules/inventory/reports";
import {
  sheetType,
  template,
  parseWorkbook,
  exportProfit,
  exportProfitTotal,
} from "@/modules/inventory/excel";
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
export const GET = api({ permission: P.INVENTORY, total: true }, async ({ branches, req }) => {
  const q = new URL(req.url).searchParams;
  const type = q.get("excel");
  let data;
  if (type === "profit") {
    // Xuất theo đúng phạm vi đang xem: một chi nhánh, hoặc mọi chi nhánh người này được xem lãi lỗ và xuất tệp
    const allowed = branches.filter((b) => {
      const access = accessFor(b.grants);
      return access.finance && access.export;
    });
    if (!allowed.length) throw forbidden();
    const period = rangeSchema.parse(Object.fromEntries(q));
    const parts = await mapLimit(allowed, async (b) => {
      const d = await overview(b.branchId, accessFor(b.grants), period);
      return {
        branchId: b.branchId,
        name: b.branchName,
        data: d,
        profit: await financials(b.branchId, d),
      };
    });
    data =
      parts.length === 1
        ? await exportProfit(parts[0].data, parts[0].profit)
        : await exportProfitTotal(parts);
  } else {
    // Tệp mẫu kèm danh mục nguyên liệu của một kho, nên phải biết là kho nào
    if (branches.length !== 1) throw badRequest("Chọn chi nhánh trước đã.");
    data = await template(branches[0].branchId, sheetType.parse(type));
  }
  return new Response(data, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": "attachment; filename=" + type + ".xlsx",
      "Cache-Control": "no-store",
    },
  });
});
