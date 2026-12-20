import "server-only";
import { prisma, transaction, type Tx } from "@/lib/db";
import { conflict, forbidden } from "@/lib/errors";
import { newId } from "@/lib/id";
import { writeAudit, type AuditActor } from "@/modules/audit/audit";
import { PHOTO_DAYS } from "./clock-shared";
import { sealPhoto } from "./clock-photo";

export const deviceCode = (fp: string) =>
  fp.slice(0, 4).toUpperCase() + " " + fp.slice(4, 8).toUpperCase();
const active = "APPROVED";
const waiting = "PENDING";
export async function listDevices(branchId: string) {
  const devices = await prisma.clockDevice.findMany({
    where: { branchId, employee: { leftOn: null }, state: { in: [waiting, active] } },
    select: {
      id: true,
      state: true,
      fingerprint: true,
      createdAt: true,
      employee: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  return devices.map((d) => ({
    id: d.id,
    state: d.state,
    name: d.employee.name,
    code: deviceCode(d.fingerprint),
    createdAt: d.createdAt.toISOString(),
  }));
}

// Khóa theo chi nhánh giống ghi công, kể cả khi hai quản lý duyệt đồng thời.
async function lockBranch(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM branches WHERE id=${id} FOR UPDATE`;
}
export async function requestDevice(actor: AuditActor, fingerprint: string) {
  const { branchId, userId } = actor;
  if (!userId) throw forbidden();
  return transaction(async (tx) => {
    await lockBranch(tx, branchId);
    const employee = await tx.employee.findFirst({ where: { branchId, userId, leftOn: null } });
    if (!employee) throw forbidden("Tài khoản chưa gắn với hồ sơ nhân viên đang làm việc.");
    const device = await tx.clockDevice.findUnique({
      where: { branchId_fingerprint: { branchId, fingerprint } },
    });
    if (device) {
      if (device.employeeId !== employee.id)
        throw forbidden("Trình duyệt này đã gắn với nhân viên khác. Hãy dùng thiết bị cá nhân.");
      if (device.state === "REVOKED")
        throw forbidden("Thiết bị đã bị thu hồi. Liên hệ quản lý để đăng ký lại.");
      // Máy ngừng dùng vì chuyển cơ sở phải được duyệt lại nếu nhân viên quay về.
      if (device.state !== "MOVED")
        return { pending: device.state !== active, code: deviceCode(fingerprint) };
    }
    if (await tx.clockDevice.count({ where: { branchId, employeeId: employee.id, state: active } }))
      throw forbidden(
        "Đã có thiết bị khác được duyệt. Nhờ quản lý thu hồi thiết bị cũ trước khi đổi máy.",
      );
    if (
      await tx.clockDevice.count({ where: { branchId, employeeId: employee.id, state: waiting } })
    )
      throw conflict("Bạn có thiết bị đang chờ duyệt. Nhờ quản lý kiểm tra yêu cầu cũ.");
    const row = device
      ? await tx.clockDevice.update({
          where: { id: device.id, state: "MOVED" },
          data: { state: waiting },
        })
      : await tx.clockDevice.create({
          data: { branchId, employeeId: employee.id, fingerprint },
        });
    await writeAudit(tx, actor, {
      action: "staff.device_request",
      entityType: "staff",
      entityId: row.id,
      entityLabel: employee.name,
      after: { code: deviceCode(fingerprint) },
      sensitive: true,
    });
    return { pending: true, code: deviceCode(fingerprint) };
  });
}

export async function decideDevice(actor: AuditActor, id: string, approve: boolean) {
  const { branchId } = actor;
  return transaction(async (tx) => {
    await lockBranch(tx, branchId);
    const row = await tx.clockDevice.findFirst({
      where: { branchId, id, employee: { leftOn: null } },
      include: { employee: true },
    });
    if (!row || ![active, waiting].includes(row.state) || (approve && row.state !== waiting))
      throw conflict("Yêu cầu đã thay đổi. Hãy tải lại danh sách.");
    if (approve && row.employee.userId === actor.userId)
      throw forbidden("Cần một quản lý khác duyệt thiết bị của bạn.");
    if (
      approve &&
      (await tx.clockDevice.count({
        where: { branchId, employeeId: row.employeeId, state: active },
      }))
    )
      throw conflict("Hãy thu hồi thiết bị cũ trước.");
    const state = approve ? active : "REVOKED";
    await tx.clockDevice.update({ where: { id }, data: { state } });
    await writeAudit(tx, actor, {
      action: approve ? "staff.device_approve" : "staff.device_revoke",
      entityType: "staff",
      entityId: id,
      entityLabel: row.employee.name,
      before: { state: row.state },
      after: { state, code: deviceCode(row.fingerprint) },
      sensitive: true,
    });
    return { id };
  });
}

export type PunchProof = {
  fingerprint: string;
  qrSlot: number;
  expiresAt: number;
  jpeg: Buffer;
  photoHash: string;
};
export async function saveProof(
  tx: Tx,
  branchId: string,
  employeeId: string,
  scheduleId: string,
  action: "IN" | "OUT",
  proof: PunchProof,
  now: Date,
) {
  if (proof.expiresAt <= now.getTime())
    throw forbidden("Lượt quét đã hết hạn. Quét mã mới tại quầy.");
  const device = await tx.clockDevice.findFirst({
    where: { branchId, employeeId, fingerprint: proof.fingerprint, state: active },
  });
  if (!device) throw forbidden("Thiết bị chưa được duyệt hoặc đã bị thu hồi.");
  const { qrSlot, photoHash } = proof;
  if (
    await tx.clockProof.findFirst({
      where: {
        branchId,
        OR: [{ deviceId: device.id, qrSlot }, { photoHash }, { scheduleId, action }],
      },
      select: { id: true },
    })
  )
    throw conflict("Mã hoặc ảnh đã dùng. Kiểm tra ca rồi quét mã mới và chụp lại.");
  const id = newId();
  await tx.clockProof.create({
    data: {
      id,
      branchId,
      scheduleId,
      deviceId: device.id,
      action,
      qrSlot,
      capturedAt: now,
      expiresAt: new Date(now.getTime() + PHOTO_DAYS * 86400000),
      photoHash,
      photo: sealPhoto(branchId, id, proof.jpeg),
    },
  });
}
