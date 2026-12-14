import { api, readUpload } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { importMenu } from "@/modules/menu/excel";
import { publish } from "@/modules/realtime/bus";

// Nhập thực đơn từ Excel (1A.1.12). ?kiem-tra=1 chỉ kiểm tra, không nhập.
export const POST = api({ permission: P.MENU }, async ({ req, actor }) => {
  const dryRun = new URL(req.url).searchParams.get("kiem-tra") === "1";
  const result = await importMenu(actor, await readUpload(req), dryRun);
  if (result.imported > 0) publish({ type: "menu.changed", branchId: actor.branchId, data: {} });
  return result;
});
