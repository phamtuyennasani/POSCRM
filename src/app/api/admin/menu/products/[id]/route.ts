import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import {
  deleteProduct,
  getProduct,
  productInputSchema,
  saveProduct,
} from "@/modules/menu/products";
import { publish } from "@/modules/realtime/bus";

export const GET = api<{ id: string }>({ permission: P.MENU }, async ({ user, params }) => ({
  product: await getProduct(user.branchId, params.id),
}));

export const PUT = api<{ id: string }>({ permission: P.MENU }, async ({ req, actor, params }) => {
  const p = await saveProduct(actor, params.id, await readJson(req, productInputSchema));
  publish({ type: "menu.changed", branchId: actor.branchId, data: {} });
  return { id: p.id, code: p.code };
});

export const DELETE = api<{ id: string }>({ permission: P.MENU }, async ({ actor, params }) => {
  await deleteProduct(actor, params.id);
  publish({ type: "menu.changed", branchId: actor.branchId, data: {} });
  return { ok: true };
});
