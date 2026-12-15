import { api, readJson } from "@/server/api";
import { forbidden } from "@/lib/errors";
import { P } from "@/modules/auth/permissions";
import { reissue, reissueSchema } from "@/modules/einvoice/admin";

// Phát hành lại một hoặc nhiều hóa đơn chờ gửi, lỗi (2.1.7).
export const POST = api({ permission: P.REPORT }, async ({ req, user, actor }) => {
  if (user.grants[P.REPORT] !== "ALL") throw forbidden();
  return reissue(actor, await readJson(req, reissueSchema));
});
