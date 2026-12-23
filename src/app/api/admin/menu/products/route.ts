import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import {
  listProductsOf,
  productFilterSchema,
  productInputSchema,
  saveProduct,
} from "@/modules/menu/products";
import { publish } from "@/modules/realtime/bus";

// Trang Món xem gộp thì trả món của mọi chi nhánh đang xem, mỗi dòng ghi rõ chi nhánh
export const GET = api({ permission: P.MENU, total: true }, async ({ req, branches }) => {
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  return {
    products: await listProductsOf(
      branches.map((b) => b.branchId),
      productFilterSchema.parse(sp),
    ),
  };
});

export const POST = api({ permission: P.MENU }, async ({ req, actor }) => {
  const p = await saveProduct(actor, null, await readJson(req, productInputSchema));
  publish({ type: "menu.changed", branchId: actor.branchId, data: {} });
  return { id: p.id, code: p.code };
});
