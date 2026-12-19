import { P, hasFull, type Grants } from "@/modules/auth/permissions";
export function accessFor(g: Grants) {
  return {
    admin: hasFull(g, P.SYSTEM),
    finance: hasFull(g, P.REPORT) && hasFull(g, P.INVENTORY),
    export: hasFull(g, P.EXPORT),
  };
}
