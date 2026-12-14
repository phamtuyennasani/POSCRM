import { z } from "zod";
import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { parseKind, testPrintTemplate } from "@/modules/printing/template-service";

// In thử mẫu in ra máy in đã chọn, bằng dữ liệu mẫu.
export const POST = api<{ kind: string }>(
  { permission: P.MENU },
  async ({ req, actor, params }) => {
    const body = await readJson(
      req,
      z.object({
        printerId: z.string().length(26),
        options: z.record(z.string(), z.unknown()).default({}),
      }),
    );
    return testPrintTemplate(actor, parseKind(params.kind), body.options, body.printerId);
  },
);
