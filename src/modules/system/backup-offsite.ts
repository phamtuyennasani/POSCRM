// Bản sao lưu ngoài VPS (8A.6, quyết định 119). Mã hóa ngay trên máy chủ rồi mới gửi, nơi giữ hộ không đọc
// được dữ liệu của quán. Gửi bằng rclone nên dùng được S3, Google Drive, SFTP… mà không phải sửa phần mềm.
// Không phụ thuộc Next.js để `pnpm restore` dùng chung.
import { spawn } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes, randomUUID, scrypt } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open, readdir, rename, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { isBackupName, verifyBackup } from "./backup-core";

// Tệp mã hóa: 8 byte nhận dạng, 16 byte muối, 12 byte số dùng một lần, dữ liệu, 16 byte xác thực.
const MAGIC = Buffer.from("POSCRM01");
const HEAD = MAGIC.length + 16 + 12;
const TAG = 16;
export const SEALED = ".enc";
/** Mỗi lần gửi kiểm tra thêm các bản mới nhất, để lần rớt mạng trước được gửi bù. */
const CATCH_UP = 5;

const derive = promisify(scrypt) as (pass: string, salt: Buffer, len: number) => Promise<Buffer>;

export interface OffsiteConfig {
  remote: string;
  key: string;
}

/** null khi chưa khai báo; khai báo thiếu một nửa thì báo lỗi để không tưởng nhầm là đang chạy. */
export function offsiteConfig(vars: Record<string, string | undefined> = process.env) {
  const remote = vars.BACKUP_REMOTE?.trim().replace(/\/+$/, "") ?? "";
  const key = vars.BACKUP_KEY?.trim() ?? "";
  if (!remote) return null;
  if (key.length < 32)
    throw new Error("BACKUP_KEY trong .env phải dài ít nhất 32 ký tự để mã hóa bản sao lưu ngoài.");
  return { remote, key } satisfies OffsiteConfig;
}

export async function sealBackup(src: string, dest: string, pass: string) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", await derive(pass, salt, 32), iv);
  async function* body() {
    yield Buffer.concat([MAGIC, salt, iv]);
    for await (const chunk of createReadStream(src)) yield cipher.update(chunk as Buffer);
    yield cipher.final();
    yield cipher.getAuthTag();
  }
  await pipeline(Readable.from(body()), createWriteStream(dest, { flags: "wx", mode: 0o600 }));
}

/** Giải mã ra `dest`. Sai mã khóa hoặc tệp bị sửa thì không để lại tệp nào. */
export async function openBackup(src: string, dest: string, pass: string) {
  const { size } = await stat(src);
  const name = path.basename(src);
  if (size < HEAD + TAG) throw new Error(`Tệp ${name} không trọn vẹn.`);
  const file = await open(src);
  const head = Buffer.alloc(HEAD);
  const tag = Buffer.alloc(TAG);
  try {
    await file.read(head, 0, HEAD, 0);
    await file.read(tag, 0, TAG, size - TAG);
  } finally {
    await file.close();
  }
  if (!head.subarray(0, MAGIC.length).equals(MAGIC))
    throw new Error(`Tệp ${name} không phải bản sao lưu đã mã hóa của PosCRM.`);
  const salt = head.subarray(MAGIC.length, MAGIC.length + 16);
  const decipher = createDecipheriv(
    "aes-256-gcm",
    await derive(pass, salt, 32),
    head.subarray(MAGIC.length + 16),
  );
  decipher.setAuthTag(tag);
  const temp = `${dest}.${randomUUID()}.tmp`;
  try {
    await pipeline(
      size === HEAD + TAG
        ? Readable.from([])
        : createReadStream(src, { start: HEAD, end: size - TAG - 1 }),
      decipher,
      createWriteStream(temp, { flags: "wx", mode: 0o600 }),
    );
    await rename(temp, dest);
  } catch {
    await unlink(temp).catch(() => {});
    throw new Error(`Không mở được ${name}. Mã khóa BACKUP_KEY không đúng hoặc tệp đã bị hỏng.`);
  }
}

/** Chạy rclone. Cấu hình tài khoản nơi lưu nằm trong tệp cấu hình của rclone, không đi qua phần mềm. */
async function rclone(args: string[]) {
  const child = spawn(
    /* turbopackIgnore: true */ process.env.RCLONE_BIN?.trim() || "rclone",
    args,
    {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    },
  );
  let out = "";
  let err = "";
  child.stdout.on("data", (d) => (out += d.toString()));
  child.stderr.on("data", (d) => (err += d.toString()));
  const code = await new Promise<number>((resolve, reject) => {
    child.once("error", (e) =>
      reject(
        new Error(
          (e as NodeJS.ErrnoException).code === "ENOENT"
            ? "Chưa cài rclone trên máy chủ nên không gửi được bản sao lưu ra ngoài."
            : `Không chạy được rclone: ${e.message}`,
        ),
      ),
    );
    child.once("close", (c) => resolve(c ?? 1));
  });
  // Thư mục chưa có bản nào thì rclone báo mã 3, coi như danh sách trống.
  if (code === 3 && args[0] === "lsf") return [];
  if (code !== 0)
    throw new Error(
      `Nơi lưu ngoài báo lỗi (mã ${code}): ${err.replace(/\s+/g, " ").trim().slice(-300)}`,
    );
  return out.split(/\r?\n/).filter(Boolean);
}

function isSealed(name: string) {
  return name.endsWith(SEALED) && isBackupName(name.slice(0, -SEALED.length));
}

/** Các bản đang có ở nơi lưu ngoài, mới nhất ở trên. */
export async function listOffsite(c: OffsiteConfig) {
  return (await rclone(["lsf", "--files-only", c.remote])).filter(isSealed).sort().reverse();
}

/** Gửi các bản mới nhất còn thiếu, kiểm tra đã tới nơi, rồi giữ lại `keep` bản ở đó. */
export async function syncOffsite(c: OffsiteConfig, localDir: string, keep: number) {
  const local = (await readdir(localDir).catch(() => [] as string[])).filter(isBackupName);
  const wanted = local.sort().reverse().slice(0, Math.min(CATCH_UP, keep));
  if (!wanted.length) throw new Error("Máy chủ chưa có bản sao lưu nào để gửi ra ngoài.");
  const there = new Set(await listOffsite(c));
  const sent: string[] = [];
  // Gửi bản cũ trước để rớt mạng giữa chừng thì lần sau vẫn thấy bản mới nhất còn thiếu.
  for (const name of wanted.reverse()) {
    if (there.has(name + SEALED)) continue;
    const temp = path.join(localDir, `.${name}.${randomUUID()}${SEALED}`);
    try {
      await sealBackup(path.join(localDir, name), temp, c.key);
      await rclone(["copyto", "--retries", "2", temp, `${c.remote}/${name}${SEALED}`]);
    } finally {
      await unlink(temp).catch(() => {});
    }
    sent.push(name);
  }
  const now = await listOffsite(c);
  const latest = local[0] + SEALED;
  if (!now.includes(latest)) throw new Error(`Đã gửi nhưng nơi lưu ngoài không thấy ${latest}.`);
  const old = now.slice(keep);
  for (const name of old) await rclone(["deletefile", `${c.remote}/${name}`]);
  return { sent, removed: old.length, count: now.length - old.length, latest: local[0] };
}

/** Tải một bản về, giải mã và kiểm tra trọn vẹn. Trả về đường dẫn tệp .sql.gz dùng để khôi phục. */
export async function fetchOffsite(c: OffsiteConfig, name: string, dir: string) {
  if (!isSealed(name)) throw new Error(`Tên bản sao lưu không đúng: ${name}`);
  const sealed = path.join(dir, `.${randomUUID()}${SEALED}`);
  const dest = path.join(dir, name.slice(0, -SEALED.length));
  try {
    await rclone(["copyto", `${c.remote}/${name}`, sealed]);
    await openBackup(sealed, dest, c.key);
  } finally {
    await unlink(sealed).catch(() => {});
  }
  await verifyBackup(dest);
  return dest;
}
