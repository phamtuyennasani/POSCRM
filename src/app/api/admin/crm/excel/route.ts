import { api } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { badRequest } from "@/lib/errors";
import { importExcel, workbook } from "@/modules/crm/excel";
// Tệp xuất theo đúng phạm vi trang đang xem: mọi chi nhánh, hoặc chi nhánh đang lọc
export const GET = api({ permission: P.CUSTOMER, total: true }, async ({ branches }) => {
  const places = branches.map((b) => ({ id: b.branchId, name: b.branchName }));
  return new Response(await workbook(places), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": "attachment; filename=khach-hang.xlsx",
      "Cache-Control": "no-store",
    },
  });
});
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
