import type { Metadata } from "next";
import { pageUserWith } from "@/server/auth";
import { P } from "@/modules/auth/permissions";
import { ApprovalProvider } from "@/components/auth/approval";
import { IdleLock } from "@/components/auth/idle-lock";
import { PosApp } from "@/components/pos/pos-app";
import { getCatalog } from "@/modules/menu/catalog";
import { getFloor } from "@/modules/orders/queries";
import { getPosSetup } from "@/modules/orders/pos-setup";
import { getSetting } from "@/modules/settings/settings";
import { currentShift, shiftStatus } from "@/modules/shifts/shifts";

export const metadata: Metadata = { title: "Thu ngân" };

/** Ca đang mở (1B.4): người thu tiền thấy cả số liệu ca, người khác chỉ biết ca có mở không. */
async function loadShift(branchId: string, canPay: boolean) {
  if (!canPay) return { open: await shiftStatus(branchId), detail: null, last: null };
  const { shift, last } = await currentShift(branchId);
  return {
    open: shift
      ? { id: shift.id, name: shift.name, openedBy: shift.openedBy, openedAt: shift.openedAt }
      : null,
    detail: shift,
    last,
  };
}

// Màn thu ngân (1A.5): dựng sẵn thực đơn, sơ đồ bàn; sau đó mọi thao tác đi qua API.
export default async function PosPage() {
  const me = await pageUserWith(P.ORDER, "pos");
  const [catalog, floor, setup, idle, shift] = await Promise.all([
    getCatalog(me.branchId),
    getFloor(me.branchId),
    getPosSetup(me.branchId),
    getSetting(me.branchId, "auth.idleLockMinutes"),
    loadShift(me.branchId, !!me.grants[P.PAYMENT]),
  ]);
  return (
    <ApprovalProvider>
      <IdleLock minutes={idle} />
      <PosApp
        me={{
          id: me.userId,
          name: me.displayName,
          branchName: me.branchName,
          roleName: me.roleName,
          dutyManager: me.dutyManager,
          roleCode: me.roleCode,
          grants: me.grants,
        }}
        catalog={catalog}
        floor={floor}
        setup={setup}
        shift={shift}
      />
    </ApprovalProvider>
  );
}
