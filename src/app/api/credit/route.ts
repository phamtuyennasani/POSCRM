import { publicApi } from "@/server/api";
import { badRequest, forbidden } from "@/lib/errors";

import { limit } from "@/modules/access/zone";
import { signedCredit, receiveBranchCredit } from "@/modules/guest/credit";
export const POST = publicApi(async ({ req }) => {
  if (!limit("credit", 180) || !process.env.POS_CREDIT_SECRET) throw forbidden();
  if (Number(req.headers.get("content-length")) > 8192) throw badRequest("Dữ liệu quá lớn");
  const body = await req.text();
  if (body.length > 8192) throw badRequest("Dữ liệu quá lớn");
  const d = signedCredit(
    body,
    req.headers.get("x-pos-time") ?? "",
    req.headers.get("x-pos-signature") ?? "",
  );
  await receiveBranchCredit(d);
  return { ok: true };
});
