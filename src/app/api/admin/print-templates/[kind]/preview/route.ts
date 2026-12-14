import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { parseKind, previewTemplate } from "@/modules/printing/template-service";

// Xem trước mẫu in bằng dữ liệu mẫu, theo tùy chọn đang chỉnh (chưa lưu).
export const POST = api<{ kind: string }>({ permission: P.MENU }, async ({ req, user, params }) => {
  const body = await readJson(
    req,
    z.object({
      options: z.record(z.string(), z.unknown()).default({}),
      paperWidth: z.union([z.literal(58), z.literal(80)]).default(80),
    }),
  );
  return previewTemplate(user.branchId, parseKind(params.kind), body.options, body.paperWidth);
});
