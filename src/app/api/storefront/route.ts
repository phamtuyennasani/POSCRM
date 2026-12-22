import { publicApi, readJson } from "@/server/api";
import { badRequest, forbidden, AppError } from "@/lib/errors";
import { metaFromRequest } from "@/server/auth";
import { atShop, limit, limitKey } from "@/modules/access/zone";
import { place, shopper, storefront, track, verifyOrder } from "@/modules/extensions/shop";
export const POST = publicApi(async ({ req }) => {
  if (!atShop(req)) throw forbidden();
  if (
    !req.headers.get("content-type")?.includes("application/json") ||
    Number(req.headers.get("content-length")) > 32000
  )
    throw badRequest("Kiểm tra dữ liệu gửi");
  const ip = limitKey(metaFromRequest(req).ip);
  if (!limit("shop:" + ip, 180)) throw badRequest("Vui lòng thử lại sau");
  try {
    const d = await readJson(req, shopper);
    switch (d.op) {
      case "menu":
        return await storefront(d.code);
      case "send":
        if (!limit("shop-send:" + ip, 15) || !limit("shop-order:" + d.phone, 3, 3600000))
          throw badRequest("Đã đạt giới hạn đặt món");
        return await place(d);
      case "verify":
        if (!limit("shop-verify:" + d.phone, 5, 300000)) throw badRequest("Đã đạt giới hạn thử mã");
        return await verifyOrder(d);
      case "status":
        return await track(d);
    }
  } catch (e) {
    if (e instanceof AppError) throw new AppError(e.code, e.message);
    throw badRequest("Vui lòng kiểm tra thông tin đơn hàng");
  }
});
