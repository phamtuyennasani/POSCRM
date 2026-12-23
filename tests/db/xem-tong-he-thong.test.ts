import { afterAll, beforeAll, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { newId } from "@/lib/id";
import { ALL_BRANCHES, BRANCH_HEADER } from "@/lib/branch-scope";
import { createSession } from "@/modules/auth/session";
import { branchAction, manageBranch } from "@/modules/extensions/branches";
import { createAgent, type AgentList } from "@/modules/printing/agents";
import { getSettings } from "@/modules/settings/settings";
import type { backupOverview } from "@/modules/system/backup-admin";
import { alertsOf } from "@/modules/system/alerts";
import { listUsersOf } from "@/modules/users/users";
import * as usersRoute from "@/app/api/admin/users/route";
import * as userRoute from "@/app/api/admin/users/[id]/route";
import * as userActiveRoute from "@/app/api/admin/users/[id]/active/route";
import * as rolesRoute from "@/app/api/admin/roles/route";
import * as settingsRoute from "@/app/api/admin/settings/route";
import * as queueRoute from "@/app/api/admin/queue/route";
import * as retryRoute from "@/app/api/admin/queue/[id]/retry/route";
import * as backupsRoute from "@/app/api/admin/backups/route";
import * as agentsRoute from "@/app/api/admin/print-agents/route";
import * as agentRoute from "@/app/api/admin/print-agents/[id]/route";
import * as installerRoute from "@/app/api/admin/print-agents/bo-cai/route";
import { ensureSeed, noParams, params, request } from "./helpers";

// Trang Quản lý xem gộp (quyết định 146), nhóm cài đặt quán và hệ thống: người dùng, hàng đợi, sao lưu, trạm in.
// Xem tất cả là hợp của các chi nhánh mình làm chủ; ghi thì luôn vào đúng một chi nhánh.

let home: string, lake: string, stranger: string, owner: string, token: string;
/** Yêu cầu của chủ quán gửi kèm chi nhánh trang đang lọc; "all" là đang xem tất cả. */
const at = (branch: string) => ({ token, headers: { [BRANCH_HEADER]: branch } });
const all = () => at(ALL_BRANCHES);
const json = async <T>(res: Promise<Response>) => (await (await res).json()) as T;
const roleOf = async (branchId: string, code: string) =>
  (await prisma.role.findFirstOrThrow({ where: { branchId, code, deletedAt: null } })).id;
const person = (username: string, roleId: string) => ({
  displayName: "Người " + username,
  username,
  roleId,
  loginMethod: "PIN",
  secret: "4321",
});
const job = (branchId: string, type: string, status: "FAILED" | "DONE" | "PENDING") =>
  prisma.outboxJob.create({
    data: {
      id: newId(),
      branchId,
      type,
      status,
      payload: {},
      label: "Xem tổng",
      finishedAt: status === "PENDING" ? null : new Date(),
    },
  });

beforeAll(async () => {
  // Một chủ quán riêng với hai chi nhánh riêng của bài này: bài khác thêm chi nhánh cho chủ quán mẫu cũng không
  // làm lệch "tất cả" ở đây, và bài này không ghi gì vào chi nhánh mẫu.
  const seed = (await ensureSeed()).branch.id;
  const boss = await prisma.user.create({
    data: { username: "chu.he.thong", displayName: "Chủ hệ thống" },
  });
  owner = boss.id;
  const role = await prisma.role.findFirstOrThrow({ where: { branchId: seed, code: "OWNER" } });
  // Mở chi nhánh cần đang là chủ một nơi: mượn quyền ở chi nhánh mẫu rồi trả lại ngay
  const lent = { userId: owner, branchId: seed };
  await prisma.userBranchRole.create({ data: { ...lent, roleId: role.id } });
  const open = async (code: string, name: string) =>
    (
      await manageBranch(
        { branchId: seed, userId: owner, userName: boss.displayName },
        branchAction.parse({
          op: "create",
          code,
          name,
          address: "12 Phố Thử",
          phone: "",
          taxCode: "",
        }),
        newId(),
      )
    ).id;
  home = await open("HTA", "Chi nhánh Bờ Hồ");
  lake = await open("HTB", "Chi nhánh Hồ Tây");
  await prisma.userBranchRole.delete({ where: { userId_branchId: lent } });
  token = (await createSession({ userId: owner, branchId: home, hours: 1 })).token;
  // Quán của người khác: có người dùng, việc trong hàng đợi và trạm in riêng, không bao giờ được lọt vào
  stranger = (await prisma.branch.create({ data: { code: "HTX", name: "Quán khác" } })).id;
  const cashier = await prisma.role.create({
    data: { branchId: stranger, code: "CASHIER", name: "Thu ngân", isSystem: true },
  });
  const outsider = await prisma.user.create({
    data: { username: "ht.nguoi-la", displayName: "Người lạ" },
  });
  await prisma.userBranchRole.create({
    data: { userId: outsider.id, branchId: stranger, roleId: cashier.id },
  });
  await job(stranger, "thu.xem-tong", "FAILED");
  await job(stranger, "backup", "DONE");
  await createAgent({ branchId: stranger, userId: null, userName: "Người lạ" }, "Trạm quán khác");
});

// Bài khác chạy hàng đợi sẽ vớ phải việc còn chờ (kể cả một lần sao lưu thật), nên dọn hết việc và trạm in của
// các chi nhánh riêng trước khi rời đi.
afterAll(async () => {
  const mine = { branchId: { in: [home, lake, stranger] } };
  await prisma.outboxJob.deleteMany({ where: mine });
  await prisma.printAgent.deleteMany({ where: mine });
});

type UserList = { users: { id: string; branchId: string; username: string; roleName: string }[] };
const users = (branch: string) =>
  json<UserList>(usersRoute.GET(request("/api/admin/users", at(branch)), noParams));

it("Người dùng: xem tất cả là hợp của các chi nhánh, mỗi người ở mỗi nơi một dòng", async () => {
  const add = (branch: string, username: string, role: string) =>
    usersRoute.POST(
      request("/api/admin/users", { ...at(branch), body: person(username, role) }),
      noParams,
    );
  expect((await add(lake, "ht.thu-ngan", await roleOf(lake, "CASHIER"))).status).toBe(200);
  // Vai trò của chi nhánh khác thì không gán được: ô chọn vai trò phải theo chi nhánh của dòng
  expect((await add(lake, "ht.sai-vai-tro", await roleOf(home, "CASHIER"))).status).toBe(400);
  // Thêm mới khi đang xem tất cả mà chưa chọn chi nhánh thì bị từ chối, không ghi bừa vào nơi đăng nhập
  const blind = await usersRoute.POST(
    request("/api/admin/users", {
      ...all(),
      body: person("ht.khong-noi-nao", await roleOf(home, "CASHIER")),
    }),
    noParams,
  );
  expect(blind.status).toBe(400);
  expect(await prisma.user.count({ where: { username: "ht.khong-noi-nao" } })).toBe(0);

  const [merged, a, b] = await Promise.all([users(ALL_BRANCHES), users(home), users(lake)]);
  const key = (u: UserList["users"][number]) => `${u.branchId}:${u.id}`;
  expect(merged.users.map(key).sort()).toEqual([...a.users, ...b.users].map(key).sort());
  expect(a.users.every((u) => u.branchId === home)).toBe(true);
  expect(a.users.map((u) => u.username)).toEqual(["chu.he.thong"]);
  expect(b.users.map((u) => u.username).sort()).toEqual(["chu.he.thong", "ht.thu-ngan"]);
  // Chủ quán làm chủ cả hai nơi nên có hai dòng, mỗi dòng mang vai trò của chi nhánh đó
  expect(merged.users.filter((u) => u.id === owner).map((u) => u.branchId)).toEqual(
    expect.arrayContaining([home, lake]),
  );
  expect(merged.users.some((u) => u.username === "ht.nguoi-la" || u.branchId === stranger)).toBe(
    false,
  );
  // Gửi kèm chi nhánh của người khác thì bị chặn chứ không trả về gì
  const foreign = await usersRoute.GET(request("/api/admin/users", at(stranger)), noParams);
  expect(foreign.status).toBe(403);
  expect((await listUsersOf([lake])).map((u) => u.username).sort()).toEqual([
    "chu.he.thong",
    "ht.thu-ngan",
  ]);
});

it("Sửa, ngừng một người trong bảng gộp là ghi vào chi nhánh của dòng đó", async () => {
  const row = (await users(ALL_BRANCHES)).users.find((u) => u.username === "ht.thu-ngan")!;
  expect(row.branchId).toBe(lake);
  const edit = (branch: string, roleId: string) =>
    userRoute.PUT(
      request(`/api/admin/users/${row.id}`, {
        ...at(branch),
        method: "PUT",
        body: { ...person("ht.thu-ngan", roleId), secret: null },
      }),
      params({ id: row.id }),
    );
  const kitchen = await roleOf(lake, "KITCHEN");
  // Gửi nhầm chi nhánh, hoặc chưa chọn chi nhánh: không tìm thấy người đó ở đấy nên không sửa gì
  expect((await edit(home, await roleOf(home, "KITCHEN"))).status).toBe(404);
  expect((await edit(ALL_BRANCHES, kitchen)).status).toBe(400);
  expect((await edit(lake, kitchen)).status).toBe(200);
  expect(
    await prisma.userBranchRole.findMany({
      where: { userId: row.id },
      select: { branchId: true, roleId: true },
    }),
  ).toEqual([{ branchId: lake, roleId: kitchen }]);
  const log = await prisma.auditLog.findFirstOrThrow({
    where: { action: "user.update", entityId: row.id },
    orderBy: { id: "desc" },
  });
  expect(log.branchId).toBe(lake);

  const stop = (branch: string) =>
    userActiveRoute.POST(
      request(`/api/admin/users/${row.id}/active`, { ...at(branch), body: { active: false } }),
      params({ id: row.id }),
    );
  expect((await stop(home)).status).toBe(404);
  expect((await prisma.user.findUniqueOrThrow({ where: { id: row.id } })).active).toBe(true);
  expect((await stop(lake)).status).toBe(200);
  expect((await prisma.user.findUniqueOrThrow({ where: { id: row.id } })).active).toBe(false);
});

it("Vai trò và cài đặt là của từng chi nhánh: không có bản xem tất cả, ghi phải chọn một nơi", async () => {
  const roles = await rolesRoute.GET(request("/api/admin/roles", all()), noParams);
  expect(roles.status).toBe(400);
  const save = (branch: string, name: string) =>
    settingsRoute.PUT(
      request("/api/admin/settings", {
        ...at(branch),
        method: "PUT",
        body: { "store.name": name },
      }),
      noParams,
    );
  expect((await save(ALL_BRANCHES, "Ghi bừa")).status).toBe(400);
  const before = (await getSettings(home))["store.name"];
  expect((await save(lake, "Lẩu Hồ Tây")).status).toBe(200);
  expect((await getSettings(lake))["store.name"]).toBe("Lẩu Hồ Tây");
  expect((await getSettings(home))["store.name"]).toBe(before);
});

type Queue = {
  counts: { pending: number; retrying: number; failed: number; doneToday: number };
  jobs: { id: string; branchId: string; type: string }[];
};
const queue = (branch: string) =>
  json<Queue>(queueRoute.GET(request("/api/admin/queue?type=thu.", at(branch)), noParams));

it("Hàng đợi: xem tất cả cộng số việc của các chi nhánh, chạy lại là chạy việc của đúng chi nhánh", async () => {
  const failedHome = await job(home, "thu.xem-tong", "FAILED");
  const failedLake = await job(lake, "thu.xem-tong", "FAILED");
  await job(lake, "thu.xem-tong", "DONE");
  await job(lake, "thu.xem-tong", "PENDING");
  const [merged, a, b] = await Promise.all([queue(ALL_BRANCHES), queue(home), queue(lake)]);
  for (const k of ["pending", "retrying", "failed", "doneToday"] as const)
    expect(merged.counts[k]).toBe(a.counts[k] + b.counts[k]);
  expect(b.counts).toMatchObject({ pending: 1, failed: 1, doneToday: 1 });
  expect(merged.jobs.map((j) => j.id).sort()).toEqual(
    [...a.jobs, ...b.jobs].map((j) => j.id).sort(),
  );
  expect(merged.jobs).toHaveLength(4);
  expect(merged.jobs.find((j) => j.id === failedLake.id)?.branchId).toBe(lake);
  expect(merged.jobs.some((j) => j.branchId === stranger)).toBe(false);

  const retry = (id: string, branch: string) =>
    retryRoute.POST(
      request(`/api/admin/queue/${id}/retry`, { ...at(branch), method: "POST" }),
      params({ id }),
    );
  // Dòng của Hồ Tây thì lệnh phải mang chi nhánh Hồ Tây; mang chi nhánh khác hoặc "tất cả" đều không chạy
  expect((await retry(failedLake.id, home)).status).toBe(404);
  expect((await retry(failedLake.id, ALL_BRANCHES)).status).toBe(400);
  expect((await retry(failedLake.id, lake)).status).toBe(200);
  const status = async (id: string) =>
    (await prisma.outboxJob.findUniqueOrThrow({ where: { id } })).status;
  expect(await status(failedLake.id)).toBe("PENDING");
  expect(await status(failedHome.id)).toBe("FAILED");
  const log = await prisma.auditLog.findFirstOrThrow({
    where: { action: "queue.retry", entityId: failedLake.id },
  });
  expect(log.branchId).toBe(lake);
});

type Backups = Omit<Awaited<ReturnType<typeof backupOverview>>, "rows"> & {
  rows: { id: string; branchId?: string }[];
  branches?: { branchId: string; settings: { keep: number; afterShiftClose: boolean } }[];
  mixed?: boolean;
};
const backups = (branch: string) =>
  json<Backups>(backupsRoute.GET(request("/api/admin/backups", at(branch)), noParams));

it("Cảnh báo đầu trang: nhiều chi nhánh cùng gặp một việc thì chỉ một dòng, không kể từng nơi", async () => {
  const more = await Promise.all(
    ["HTY", "HTZ"].map((code) => prisma.branch.create({ data: { code, name: "Nơi " + code } })),
  );
  const places = [
    { branchId: home, branchName: "Bờ Hồ" },
    { branchId: lake, branchName: "Hồ Tây" },
    ...more.map((b) => ({ branchId: b.id, branchName: b.name })),
  ];
  const texts = async (list: typeof places) =>
    (await alertsOf(list)).filter((a) => a.key === "backup.none").map((a) => [a.text, a.href]);
  const href = "/quan-ly/he-thong?tab=sao-luu";
  expect(await texts(places)).toEqual([
    ["Chưa có bản sao lưu nào ở 4 chi nhánh.", href + "&cn=all"],
  ]);
  expect(await texts(places.slice(0, 2))).toEqual([
    ["Chưa có bản sao lưu nào ở Bờ Hồ, Hồ Tây.", href + "&cn=all"],
  ]);
  // Quán một chi nhánh thì câu như cũ, không kèm tên nơi nào
  expect(await texts(places.slice(0, 1))).toEqual([["Chưa có bản sao lưu nào.", href]]);
  // Chỉ một nơi gặp thì nói rõ là nơi nào
  const ok = await job(home, "backup", "DONE");
  expect(await texts(places.slice(0, 2))).toEqual([
    ["Hồ Tây: Chưa có bản sao lưu nào.", href + "&cn=all"],
  ]);
  await prisma.outboxJob.delete({ where: { id: ok.id } });
});

it("Sao lưu: xem tất cả gom các lần sao lưu của mọi chi nhánh, cài đặt vẫn ghi từng nơi", async () => {
  const mine = [await job(home, "backup", "DONE"), await job(lake, "backup", "DONE")];
  const [merged, a, b] = await Promise.all([backups(ALL_BRANCHES), backups(home), backups(lake)]);
  expect(merged.rows.map((r) => r.id).sort()).toEqual(
    [...a.rows, ...b.rows].map((r) => r.id).sort(),
  );
  expect(merged.rows.find((r) => r.id === mine[1].id)?.branchId).toBe(lake);
  expect(merged.rows.find((r) => r.id === mine[0].id)?.branchId).toBe(home);
  expect(merged.rows.some((r) => r.branchId === stranger)).toBe(false);
  expect(merged.branches?.map((x) => x.branchId).sort()).toEqual([home, lake].sort());
  expect(merged.mixed).toBe(false);
  // Một chi nhánh thì vẫn là bản cũ, không có phần của nơi khác
  expect(a.branches).toBeUndefined();
  expect(a.rows.map((r) => r.id)).not.toContain(mine[1].id);

  const save = (branch: string, keep: number) =>
    backupsRoute.PATCH(
      request("/api/admin/backups", {
        ...at(branch),
        method: "PATCH",
        body: { externalDir: "", keep, afterShiftClose: true },
      }),
      noParams,
    );
  expect((await save(ALL_BRANCHES, 7)).status).toBe(400);
  expect((await save(lake, 7)).status).toBe(200);
  expect((await getSettings(lake))["backup.keep"]).toBe(7);
  expect((await getSettings(home))["backup.keep"]).toBe(a.settings.keep);
  const after = await backups(ALL_BRANCHES);
  expect(after.mixed).toBe(true);
  expect(after.branches?.find((x) => x.branchId === lake)?.settings.keep).toBe(7);

  // Sao lưu ngay cũng là lệnh ghi: phải đi qua một chi nhánh cụ thể
  const run = (branch: string) =>
    backupsRoute.POST(request("/api/admin/backups", { ...at(branch), method: "POST" }), noParams);
  expect((await run(ALL_BRANCHES)).status).toBe(400);
  const started = await json<{ jobId: string }>(run(lake));
  expect(
    (await prisma.outboxJob.findUniqueOrThrow({ where: { id: started.jobId } })).branchId,
  ).toBe(lake);
});

it("Trạm in: một danh sách cho mọi chi nhánh mình làm chủ, thêm và sửa theo chi nhánh của trạm", async () => {
  const add = (branch: string, name: string) =>
    agentsRoute.POST(
      request("/api/admin/print-agents", { ...at(branch), body: { name } }),
      noParams,
    );
  expect((await add(ALL_BRANCHES, "Chưa chọn nơi")).status).toBe(400);
  const here = await json<{ id: string }>(add(home, "Quầy chính"));
  const there = await json<{ id: string }>(add(lake, "Quầy Hồ Tây"));
  const where = await prisma.printAgent.findMany({
    where: { id: { in: [here.id, there.id] } },
    select: { id: true, branchId: true },
  });
  expect(where).toContainEqual({ id: here.id, branchId: home });
  expect(where).toContainEqual({ id: there.id, branchId: lake });

  const list = (branch: string) =>
    json<AgentList>(agentsRoute.GET(request("/api/admin/print-agents", at(branch)), noParams));
  const merged = await list(ALL_BRANCHES);
  const seen = [...merged.agents, ...merged.others];
  expect(seen.map((x) => [x.id, x.branch.id]).sort()).toEqual(
    [
      [here.id, home],
      [there.id, lake],
    ].sort(),
  );
  expect(seen.some((x) => x.branch.id === stranger)).toBe(false);
  // Lọc một chi nhánh: `agents` chỉ còn trạm của nơi đó
  expect((await list(lake)).agents.map((x) => x.id)).toEqual([there.id]);

  const rename = (branch: string) =>
    agentRoute.PUT(
      request(`/api/admin/print-agents/${there.id}`, {
        ...at(branch),
        method: "PUT",
        body: { name: "Quầy bar Hồ Tây" },
      }),
      params({ id: there.id }),
    );
  expect((await rename(ALL_BRANCHES)).status).toBe(400);
  expect((await rename(lake)).status).toBe(200);
  const log = await prisma.auditLog.findFirstOrThrow({
    where: { action: "agent.rename", entityId: there.id },
  });
  expect(log.branchId).toBe(lake);

  // Bộ cài dùng chung cho mọi chi nhánh: đang xem tất cả vẫn tải được (ở đây máy chủ thử chưa đóng gói nên 404)
  const installer = await installerRoute.GET(
    request(`/api/admin/print-agents/bo-cai?may=mac&cn=${ALL_BRANCHES}`, { token }),
    noParams,
  );
  expect(installer.status).not.toBe(400);
});
