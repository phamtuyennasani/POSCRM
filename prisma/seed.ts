// Dữ liệu mẫu (0.2.8): 1 chi nhánh, 5 vai trò mặc định, 5 người dùng mẫu.
// Chạy lại nhiều lần không tạo trùng. Lệnh: pnpm db:seed (thêm "-- --demo" để có thực đơn, bàn mẫu)
//
// Tài khoản mẫu để thử (chỉ dùng trên máy lập trình, đổi hết trước khi dùng thật):
//   Chủ quán   minh   mật khẩu  chuquan123
//   Quản lý    hoa    PIN       2222
//   Thu ngân   mai    PIN       1111
//   Phục vụ    tuan   PIN       3333
//   Bếp        long   PIN       4444
import "dotenv/config";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { hash } from "@node-rs/argon2";
import { PrismaClient } from "../src/generated/prisma/client";
import { DEFAULT_ROLES, type RoleCode } from "../src/modules/auth/permissions";
import { seedDemo } from "./seed-demo";

function connect() {
  const u = new URL(process.env.DATABASE_URL!);
  return new PrismaClient({
    adapter: new PrismaMariaDb({
      host: u.hostname,
      port: Number(u.port || 3306),
      user: decodeURIComponent(u.username),
      password: decodeURIComponent(u.password),
      database: u.pathname.slice(1),
      timezone: "Z",
    }),
  });
}

const argon = {
  algorithm: 2 /* Argon2id */ as const,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

export async function seedBase(prisma: PrismaClient) {
  const branch = await prisma.branch.upsert({
    where: { code: "CN1" },
    create: { code: "CN1", name: "Chi nhánh chính" },
    update: {},
  });

  const roles: Record<string, string> = {};
  for (const [code, def] of Object.entries(DEFAULT_ROLES) as [
    RoleCode,
    (typeof DEFAULT_ROLES)[RoleCode],
  ][]) {
    const existing = await prisma.role.findFirst({ where: { branchId: branch.id, code } });
    const role =
      existing ??
      (await prisma.role.create({
        data: { branchId: branch.id, code, name: def.name, isSystem: code === "OWNER" },
      }));
    roles[code] = role.id;
    if (!existing) {
      await prisma.rolePermission.createMany({
        data: Object.entries(def.grants).map(([permission, scope]) => ({
          roleId: role.id,
          permission,
          scope: scope!,
        })),
      });
    }
  }

  const users: {
    username: string;
    name: string;
    role: RoleCode;
    pin?: string;
    password?: string;
  }[] = [
    { username: "minh", name: "Minh", role: "OWNER", password: "chuquan123" },
    { username: "hoa", name: "Hòa", role: "MANAGER", pin: "2222" },
    { username: "mai", name: "Mai", role: "CASHIER", pin: "1111" },
    { username: "tuan", name: "Tuấn", role: "WAITER", pin: "3333" },
    { username: "long", name: "Long", role: "KITCHEN", pin: "4444" },
  ];
  for (const u of users) {
    const existing = await prisma.user.findUnique({ where: { username: u.username } });
    const user =
      existing ??
      (await prisma.user.create({
        data: {
          username: u.username,
          displayName: u.name,
          loginMethod: u.password ? "PASSWORD" : "PIN",
          pinHash: u.pin ? await hash(u.pin, argon) : null,
          passwordHash: u.password ? await hash(u.password, argon) : null,
        },
      }));
    await prisma.userBranchRole.upsert({
      where: { userId_branchId: { userId: user.id, branchId: branch.id } },
      create: { userId: user.id, branchId: branch.id, roleId: roles[u.role] },
      update: {},
    });
  }

  const settings: Record<string, unknown> = {
    "store.name": "Nhà hàng PosCRM",
    "store.address": "",
    "day.cutoff": "04:00",
  };
  for (const [key, value] of Object.entries(settings)) {
    await prisma.setting.upsert({
      where: { branchId_key: { branchId: branch.id, key } },
      create: { branchId: branch.id, key, value: value as never },
      update: {},
    });
  }

  // Máy in "ra file" để thử khi chưa có máy in thật: phiếu in thành ảnh trong thư mục tmp/print.
  const printer =
    (await prisma.printer.findFirst({
      where: { branchId: branch.id, name: "Máy in thử (ra file)" },
    })) ??
    (await prisma.printer.create({
      data: {
        branchId: branch.id,
        name: "Máy in thử (ra file)",
        host: "file",
        port: 0,
        paperWidth: 80,
        purposes: ["receipt", "kitchen"],
      },
    }));
  for (const [i, name] of ["Bếp nóng", "Bếp lạnh", "Quầy bar"].entries()) {
    const exists = await prisma.station.findFirst({ where: { branchId: branch.id, name } });
    if (!exists) {
      await prisma.station.create({
        data: { branchId: branch.id, name, sortOrder: i, printerId: printer.id },
      });
    }
  }
  return { branch, roles };
}

async function main() {
  const prisma = connect();
  try {
    const { branch } = await seedBase(prisma);
    console.log(`Đã tạo dữ liệu mẫu cho ${branch.name} (${branch.code}).`);
    // pnpm db:seed -- --demo: thêm thực đơn và sơ đồ bàn mẫu để thử màn thu ngân
    if (process.argv.includes("--demo")) {
      const added = await seedDemo(prisma, branch.id);
      console.log(added ? "Đã thêm thực đơn và bàn mẫu." : "Thực đơn mẫu đã có, bỏ qua.");
    }
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1]?.endsWith("seed.ts")) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
