import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { parseKind, testPrintTemplate } from "@/modules/printing/template-service";

// In thử mẫu in bằng dữ liệu mẫu: ra máy in đã chọn, hoặc bằng hộp thoại của trình duyệt.
export const POST = api<{ kind: string }>(
  { permission: P.MENU },
  async ({ req, actor, params }) => {
    const body = await readJson(
      req,
      z.object({
        printerId: z.string().length(26).nullable(),
        paperWidth: z.union([z.literal(58), z.literal(80)]).default(80),
        options: z.record(z.string(), z.unknown()).default({}),
      }),
    );
    return testPrintTemplate(actor, parseKind(params.kind), body.options, {
      printerId: body.printerId,
      paper: body.paperWidth,
    });
  },
);
