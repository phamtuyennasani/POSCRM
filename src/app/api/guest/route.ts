import { publicApi, readJson } from "@/server/api";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { metaFromRequest } from "@/server/auth";
import { limit } from "@/modules/access/zone";
import { publicMenu } from "@/modules/guest/catalog";
import { submit, submitRequest, requestStatus, secret } from "@/modules/guest/requests";
import { reservation, requestBooking, submitBuyer } from "@/modules/guest/forms";
import { buyerSchema } from "@/modules/einvoice/buyer";
const schema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("menu"), code: z.string().max(150) }),
  submit.extend({ op: z.literal("send") }),
  z.object({ op: z.literal("status"), token: secret }),
  z.object({ op: z.literal("book"), code: z.string().max(150), token: secret, data: reservation }),
  z.object({ op: z.literal("buyer"), token: secret, data: buyerSchema }),
]);
export const POST = publicApi(async ({ req }) => {
  try {
    if (
      !req.headers.get("content-type")?.includes("application/json") ||
      Number(req.headers.get("content-length")) > 32000
    )
      throw new AppError("BAD_REQUEST", "Yêu cầu không hợp lệ");
    const ip = metaFromRequest(req).ip ?? "local";
    if (!limit("public:" + ip, 250)) throw new AppError("RULE_VIOLATION", "Thử lại sau một phút");
    const d = await readJson(req, schema);
    if (d.op !== "status" && !limit("guest:" + ip + ":" + d.op, d.op === "menu" ? 60 : 20))
      throw new AppError("RULE_VIOLATION", "Đã gửi nhiều yêu cầu. Vui lòng gọi nhân viên.");
    switch (d.op) {
      case "menu":
        return await publicMenu(d.code);
      case "send":
        return await submitRequest(d);
      case "status":
        return await requestStatus(d.token);
      case "book":
        return await requestBooking(d.code, d.token, d.data);
      case "buyer":
        return await submitBuyer(d.token, d.data);
    }
  } catch (e) {
    if (e instanceof AppError) throw new AppError(e.code, e.message);
    throw new AppError(
      "BAD_REQUEST",
      e instanceof z.ZodError
        ? "Vui lòng kiểm tra thông tin đã nhập"
        : "Tạm thời chưa xử lý được. Vui lòng gọi nhân viên.",
    );
  }
});
