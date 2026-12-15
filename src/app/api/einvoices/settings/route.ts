import { api, readJson } from "@/server/api";
import { forbidden } from "@/lib/errors";
import { P } from "@/modules/auth/permissions";
import { einvoiceSettings, saveEInvoiceSettings, settingsSchema } from "@/modules/einvoice/admin";

export const GET = api({ permission: P.REPORT }, async ({ user }) => {
  if (user.grants[P.REPORT] !== "ALL") throw forbidden();
  return einvoiceSettings(user.branchId);
});

// Bật, tắt phát hành và hạn gửi: quyền hệ thống (KE-HOACH 5.5)
export const PUT = api({ permission: P.SYSTEM }, async ({ req, actor }) =>
  saveEInvoiceSettings(actor, await readJson(req, settingsSchema)),
);
