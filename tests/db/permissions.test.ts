import { beforeAll, describe, expect, it } from "vitest";
import { ensureSeed, loginAs, request, noParams, params, userId } from "./helpers";
import { GET as listUsersApi, POST as createUserApi } from "@/app/api/admin/users/route";
import { PUT as updateUserApi } from "@/app/api/admin/users/[id]/route";
import { GET as getSettingsApi, PUT as putSettingsApi } from "@/app/api/admin/settings/route";
import { PUT as putPermissionsApi } from "@/app/api/admin/roles/permissions/route";
import { GET as auditApi } from "@/app/api/admin/audit/route";
import { POST as backupApi } from "@/app/api/admin/backups/route";

beforeAll(async () => {
  await ensureSeed();
});

// T0.5 Quyền: người thiếu quyền gọi thẳng API vẫn bị chặn (không chỉ ẩn nút trên giao diện).
describe("T0.5 người thiếu quyền gọi thẳng API bị chặn", () => {
  it("thu ngân, phục vụ, bếp không gọi được API quản trị", async () => {
    const targets = [() => listUsersApi, () => getSettingsApi, () => auditApi];
    for (const [username, pin] of [
      ["mai", "1111"],
      ["tuan", "3333"],
      ["long", "4444"],
    ] as const) {
      const token = await loginAs(username, pin);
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

  it("chủ quán gọi được", async () => {
    const token = await loginAs("minh", "chuquan123");
    const res = await listUsersApi(request("/api/admin/users", { token }), noParams);
    expect(res.status).toBe(200);
  });
});
