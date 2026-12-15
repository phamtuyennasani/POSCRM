import { PassThrough, Readable } from "node:stream";
import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { today } from "@/modules/reports/sales";
import { auditExport, exportRangeSchema, writeExport } from "@/modules/system/export-all";

// Xuất toàn bộ dữ liệu ra Excel (1B.6.3): ghi thẳng ra luồng tải về, không giữ cả file trong bộ nhớ.
export const GET = api({ permission: P.EXPORT }, async ({ req, user, actor }) => {
  const q = new URL(req.url).searchParams;
  const range = exportRangeSchema.parse({
    from: q.get("from") || undefined,
    to: q.get("to") || undefined,
  });
  await auditExport(actor, range);
  const name =
    range.from && range.to
      ? `du-lieu-${range.from}-den-${range.to}.xlsx`
      : `du-lieu-toan-bo-${await today(user.branchId)}.xlsx`;
  const out = new PassThrough();
  writeExport(out, user.branchId, range, { by: user.displayName }).catch((e) => {
    console.error("[xuất dữ liệu] lỗi giữa chừng:", e);
    out.destroy(e instanceof Error ? e : new Error(String(e)));
  });
  return new Response(Readable.toWeb(out) as ReadableStream<Uint8Array>, {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "cache-control": "no-store",
    },
  });
});
