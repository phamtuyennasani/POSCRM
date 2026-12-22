// Đặt mật khẩu mạnh cho chủ quán ngay trên VPS (8A.3): vào bằng tên miền từ máy chưa duyệt thì chỉ mật khẩu
// mạnh của chủ quán mới dùng được. Mật khẩu đọc từ đường ống để không lộ trong danh sách tiến trình.
//   printf '%s' "$MAT_KHAU" | pnpm exec tsx scripts/vps/chu-quan.ts minh [--moi]
// --moi: máy vừa cài, tắt các tài khoản nhân viên mẫu vì ai cũng biết mã PIN mẫu.
import "dotenv/config";
import { readFileSync } from "node:fs";
import { hash, verify } from "@node-rs/argon2";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "../../src/generated/prisma/client";
import { databaseUrl, mariadbConfig } from "../../src/lib/db-config";
import { remotePassword } from "../../src/modules/access/zone";
import { ADMIN_CODES } from "../../src/modules/auth/permissions";

const SAMPLE_PINS = { hoa: "2222", mai: "1111", tuan: "3333", long: "4444" };

export async function setOwnerPassword(
  prisma: PrismaClient,
  username: string,
  password: string,
  opts: { fresh?: boolean } = {},
) {
  if (!remotePassword(password))
    throw new Error("Mật khẩu cần ít nhất 12 ký tự, có chữ hoa, chữ thường, số và ký tự đặc biệt.");
  const user = await prisma.user.findFirst({
    where: {
      username: username.trim().toLowerCase(),
      active: true,
      deletedAt: null,
      branchRoles: { some: { role: { code: { in: ADMIN_CODES }, deletedAt: null } } },
    },
  });
  if (!user) throw new Error(`Không có tài khoản chủ quán hoặc admin tên "${username}".`);
  const passwordHash = await hash(password, {
    algorithm: 2,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: { loginMethod: "PASSWORD", passwordHash, failedAttempts: 0, lockedUntil: null },
    }),
    prisma.session.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ]);
  const off: string[] = [];
  if (opts.fresh)
    for (const [name, pin] of Object.entries(SAMPLE_PINS)) {
      const u = await prisma.user.findUnique({ where: { username: name } });
      if (!u?.active || !u.pinHash || !(await verify(u.pinHash, pin))) continue;
      await prisma.user.update({ where: { id: u.id }, data: { active: false } });
      off.push(u.displayName);
    }
  return { name: user.displayName, off };
}

async function main() {
  const [username, flag] = process.argv.slice(2);
  const password = readFileSync(0, "utf8").replace(/\r?\n$/, "");
  const prisma = new PrismaClient({ adapter: new PrismaMariaDb(mariadbConfig(databaseUrl())) });
  try {
    const r = await setOwnerPassword(prisma, username ?? "minh", password, {
      fresh: flag === "--moi",
    });
    console.log(`Đã đặt mật khẩu cho ${r.name}.`);
    if (r.off.length)
      console.log(
        `Đã tắt tài khoản mẫu: ${r.off.join(", ")}. Tạo nhân viên thật ở Quản lý → Nhân viên.`,
      );
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1]?.endsWith("chu-quan.ts"))
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
