import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { badRequest } from "@/lib/errors";
import { importExcel, workbook } from "@/modules/crm/excel";
export const GET = api(
  { permission: P.CUSTOMER },
  async ({ actor }) =>
    new Response(await workbook(actor.branchId), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": "attachment; filename=khach-hang.xlsx",
        "Cache-Control": "no-store",
      },
    }),
);
export const POST = api({ permission: P.CUSTOMER }, async ({ req, actor }) => {
  if (Number(req.headers.get("content-length")) > 5_100_000) throw badRequest("Tệp lớn hơn 5 MB");
  const file = (await req.formData()).get("file");
  if (!(file instanceof File)) throw badRequest("Chọn tệp Excel");
  return importExcel(
    actor,
    await file.arrayBuffer(),
    new URL(req.url).searchParams.get("promotion") ?? undefined,
  );
});
