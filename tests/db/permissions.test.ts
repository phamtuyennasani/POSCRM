import { beforeAll, describe, expect, it } from "vitest";
import { ensureSeed, loginAs, request, noParams, params, userId } from "./helpers";
import { GET as listUsersApi, POST as createUserApi } from "@/app/api/admin/users/route";
import { PUT as updateUserApi } from "@/app/api/admin/users/[id]/route";
import { GET as getSettingsApi, PUT as putSettingsApi } from "@/app/api/admin/settings/route";
import { PUT as putPermissionsApi } from "@/app/api/admin/roles/permissions/route";
import { GET as auditApi } from "@/app/api/admin/audit/route";
import * as rosterApi from "@/app/api/pos/roster/route";
import { GET as reportInPos } from "@/app/api/pos/shift-report/route";
import { GET as refundInPos } from "@/app/api/pos/refund-orders/route";
import { GET as payrollApi } from "@/app/api/admin/staff/route";
import { prisma } from "@/lib/db";
import { approversFor } from "@/server/auth";
import { findSession } from "@/modules/auth/session";
import { P } from "@/modules/auth/permissions";
import { listRoles } from "@/modules/users/roles";
import { GET as adminTables } from "@/app/api/admin/tables/route";
import { GET as floor } from "@/app/api/pos/floor/route";
import { POST as backupApi } from "@/app/api/admin/backups/route";

beforeAll(async () => {
  await ensureSeed();
});

// T0.5 Quyền: người thiếu quyền gọi thẳng API vẫn bị chặn (không chỉ ẩn nút trên giao diện).
describe("T0.5 người thiếu quyền gọi thẳng API bị chặn", () => {
  it("thu ngân, quản lý, phục vụ, bếp không gọi được API quản trị", async () => {
    const targets = [() => listUsersApi, () => getSettingsApi, () => auditApi];
    for (const [username, pin] of [
      ["mai", "1111"],
      ["hoa", "2222"],
      ["tuan", "3333"],
      ["long", "4444"],
    ] as const) {
      const token = await loginAs(username, pin, username === "tuan" ? "app" : "web");
      for (const t of targets) {
        const res = await t()(request("/api/admin/x", { token }), noParams);
        expect(res.status, `${username} gọi API quản trị`).toBe(403);
        expect((await res.json()).error.code).toBe("FORBIDDEN");
      }
    }
  });

  it("thu ngân không tạo được người dùng, không đổi được quyền, cài đặt, không sao lưu được", async () => {
    const token = await loginAs("mai", "1111");
    const mai = await userId("mai");
    const calls: Response[] = [
      await createUserApi(
        request("/api/admin/users", {
          token,
          body: {
            displayName: "Lén",
            username: "len",
            roleId: "0".repeat(26),
            loginMethod: "PIN",
            secret: "1234",
          },
        }),
        noParams,
      ),
      await updateUserApi(
        request(`/api/admin/users/${mai}`, {
          token,
          method: "PUT",
          body: { displayName: "Mai", username: "mai", roleId: "0".repeat(26), loginMethod: "PIN" },
        }),
        params({ id: mai }),
      ),
      await putPermissionsApi(
        request("/api/admin/roles/permissions", { token, method: "PUT", body: {} }),
        noParams,
      ),
      await putSettingsApi(
        request("/api/admin/settings", { token, method: "PUT", body: { "day.cutoff": "05:00" } }),
        noParams,
      ),
      await backupApi(request("/api/admin/backups", { token, method: "POST", body: {} }), noParams),
    ];
    for (const res of calls) expect(res.status).toBe(403);
  });

  it("phiên Thu ngân cũ vẫn chỉ dùng POS dù dữ liệu cũ có quyền quản lý", async () => {
    const token = await loginAs("mai", "1111");
    const { roleId, branchId } = (await findSession(token))!;
    const permissions = [P.REPORT, P.SYSTEM, P.KITCHEN];
    await prisma.rolePermission.createMany({
      data: permissions.map((permission) => ({
        roleId,
        permission,
        scope: permission === P.REPORT ? "OWN" : "ALL",
      })),
    });
    try {
      const session = (await findSession(token))!;
      const cashier = (await listRoles(branchId)).find((r) => r.id === roleId)!;
      for (const grants of [session.grants, cashier.grants]) {
        for (const p of permissions) expect(grants[p]).toBeUndefined();
        expect(grants[P.ORDER]).toBe("ALL");
        expect(grants[P.PAYMENT]).toBe("ALL");
      }
      expect((await adminTables(request("/api/admin/tables", { token }), noParams)).status).toBe(
        403,
      );
      expect((await floor(request("/api/pos/floor", { token }), noParams)).status).toBe(200);
      const owner = await loginAs("minh", "chuquan123");
      const res = await putPermissionsApi(
        request("/api/admin/roles/permissions", {
          token: owner,
          method: "PUT",
          body: { [roleId]: { [P.MENU]: "ALL" } },
        }),
        noParams,
      );
      expect(res.status).toBe(400);
    } finally {
      await prisma.rolePermission.deleteMany({
        where: { roleId, permission: { in: permissions } },
      });
    }
  });

  it("Quản lý điều hành ca tại POS, không quản trị hồ sơ và không chấm công thay", async () => {
    const token = await loginAs("hoa", "2222");
    const cashier = await loginAs("mai", "1111");
    const s = (await findSession(token))!;
    for (const p of [
      P.SYSTEM,
      P.REPORT,
      P.PAYROLL,
      P.CUSTOMER,
      P.MENU,
      P.INVENTORY,
      P.EXPORT,
      P.KITCHEN,
    ])
      expect(s.grants[p]).toBeUndefined();
    for (const p of [P.ORDER, P.PAYMENT, P.REFUND, P.VOID_DISCOUNT, P.PRICE_EDIT, P.DRAWER_OPEN])
      expect(s.grants[p]).toBe("ALL");
    const approvers = await approversFor(s.branchId, P.MENU);
    expect(approvers.map((row) => row.userId)).toContain(s.userId);
    expect(approvers.map((row) => row.userId)).not.toContain(await userId("mai"));
    const plan = "/api/pos/roster";
    const staff = await rosterApi.GET(request(plan, { token }), noParams);
    expect(staff.status).toBe(200);
    expect(JSON.stringify(await staff.json())).not.toMatch(
      /salary|proofs|userId|fingerprint|violation|fine/,
    );
    for (const body of [
      { op: "leave", id: s.userId },
      { op: "mark", ids: [s.userId], status: "WORK" },
      { op: "contract" },
      { op: "employee" },
    ]) {
      const response = await rosterApi.POST(
        request(plan, { token, body, headers: { "idempotency-key": "plan-protected-" + body.op } }),
        noParams,
      );
      expect(response.status).toBe(400);
    }
    expect((await payrollApi(request("/api/admin/staff", { token }), noParams)).status).toBe(403);
    expect((await rosterApi.GET(request(plan, { token: cashier }), noParams)).status).toBe(403);
    expect(
      (await reportInPos(request("/api/pos/shift-report", { token: cashier }), noParams)).status,
    ).toBe(403);
    expect(
      (await refundInPos(request("/api/pos/refund-orders", { token: cashier }), noParams)).status,
    ).toBe(403);
    const r = await reportInPos(
      request("/api/pos/shift-report?shiftId=other&day=2001-01-01", { token }),
      noParams,
    );
    expect(r.status).toBe(200);
    const { report } = await r.json();
    const cur = await prisma.shift.findFirst({ where: { branchId: s.branchId, openSlot: 1 } });
    expect(report?.shifts?.[0]?.id ?? null).toBe(cur?.id ?? null);
  });

  it("chủ quán gọi được", async () => {
    const token = await loginAs("minh", "chuquan123");
    const res = await listUsersApi(request("/api/admin/users", { token }), noParams);
    expect(res.status).toBe(200);
  });
});
