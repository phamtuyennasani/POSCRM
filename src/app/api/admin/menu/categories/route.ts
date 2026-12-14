import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { categoryInputSchema, createCategory, listCategories } from "@/modules/menu/categories";

export const GET = api({ permission: P.MENU }, async ({ user }) => ({
  categories: await listCategories(user.branchId),
}));

export const POST = api({ permission: P.MENU }, async ({ req, actor }) => {
  const c = await createCategory(actor, await readJson(req, categoryInputSchema));
  return { id: c.id };
});
