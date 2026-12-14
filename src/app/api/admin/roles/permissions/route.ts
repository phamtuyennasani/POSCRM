import { api, readJson } from "@/server/api";
import { P } from "@/modules/auth/permissions";
import { permissionMatrixSchema, savePermissionMatrix } from "@/modules/users/roles";

export const PUT = api({ permission: P.SYSTEM }, async ({ req, actor }) => {
  const matrix = await readJson(req, permissionMatrixSchema);
  return savePermissionMatrix(actor, matrix);
});
