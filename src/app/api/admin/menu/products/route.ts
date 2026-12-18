import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import {
  listProducts,
  productFilterSchema,
  productInputSchema,
  saveProduct,
} from "@/modules/menu/products";
import { publish } from "@/modules/realtime/bus";

export const GET = api({ permission: P.MENU }, async ({ req, user }) => {
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  return { products: await listProducts(user.branchId, productFilterSchema.parse(sp)) };
});

export const POST = api({ permission: P.MENU }, async ({ req, actor }) => {
  const p = await saveProduct(actor, null, await readJson(req, productInputSchema));
  publish({ type: "menu.changed", branchId: actor.branchId, data: {} });
  return { id: p.id, code: p.code };
});
