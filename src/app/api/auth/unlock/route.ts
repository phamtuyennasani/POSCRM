import { z } from "zod";
import { api, readJson } from "@/server/api";
import { checkCredentials } from "@/modules/auth/login";

// Mở khóa màn hình bằng PIN của chính người đang đăng nhập (0.3.3).
const schema = z.object({ secret: z.string().min(1).max(128) });

export const POST = api({}, async ({ req, user, meta }) => {
  const { secret } = await readJson(req, schema);
  await checkCredentials(
    { userId: user.userId, secret, branchId: user.branchId },
    { deviceName: meta.deviceName, ip: meta.ip, purpose: "login" },
  );
  return { ok: true };
});
