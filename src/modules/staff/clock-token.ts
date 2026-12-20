import "server-only";
import {
  createHash,
  createHmac,
  createPublicKey,
  randomBytes,
  timingSafeEqual,
  verify,
} from "node:crypto";
import { badRequest, forbidden } from "@/lib/errors";
import { env } from "@/lib/env";
import { CLOCK_STEP, CLOCK_GRACE, clockMessage } from "./clock-shared";

function mac(scope: string) {
  return createHmac("sha256", env().APP_SECRET)
    .update("clock:v1:" + scope)
    .digest("base64url");
}
function valid(expected: string, actual: string) {
  return (
    /^[a-zA-Z0-9_-]{43}$/.test(actual) &&
    timingSafeEqual(Buffer.from(expected), Buffer.from(actual))
  );
}
export function issueClockQr(branchId: string, now = Date.now()) {
  const slot = Math.floor(now / CLOCK_STEP);
  const payload = branchId + "." + slot;
  return { code: payload + "." + mac("qr:" + payload), remaining: (slot + 1) * CLOCK_STEP - now };
}

function deviceKey(encoded: string) {
  try {
    const key = createPublicKey({
      key: Buffer.from(encoded, "base64"),
      format: "der",
      type: "spki",
    });
    if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1")
      throw Error();
    const { x, y } = key.export({ format: "jwk" });
    return {
      key,
      fingerprint: createHash("sha256")
        .update(x + "." + y)
        .digest("hex"),
    };
  } catch {
    throw badRequest("Khóa thiết bị không hợp lệ");
  }
}

// Mã trên bảng dùng chung trong 30 giây. Sau khi quét, chỉ khóa vừa đăng ký
// mới có thể ký yêu cầu trong 2 phút tiếp theo. Một máy chỉ ghi một lượt cho mỗi mã.
export function beginScan(code: string, publicKey: string, now = Date.now()) {
  const [branchId, slot, signature] = code.split(".");
  if (
    !/^[0-9A-HJKMNP-TV-Z]{26}$/.test(branchId) ||
    slot !== String(Math.floor(now / CLOCK_STEP)) ||
    !valid(mac("qr:" + branchId + "." + slot), signature ?? "") ||
    code.split(".").length !== 3
  )
    throw forbidden("Mã QR hết hạn hoặc không hợp lệ. Quét mã mới tại quầy.");
  const { fingerprint } = deviceKey(publicKey);
  const payload = [branchId, slot, now + CLOCK_GRACE, randomBytes(16).toString("hex")].join(".");
  return {
    pass: payload + "." + mac("scan:" + payload + ":" + fingerprint),
    remaining: CLOCK_GRACE,
  };
}

export function checkScan(
  input: {
    pass: string;
    publicKey: string;
    signature: string;
    username: string;
    id?: string;
    action?: string;
    photo?: string;
  },
  now = Date.now(),
) {
  const { key, fingerprint } = deviceKey(input.publicKey);
  const fields = input.pass.split(".");
  const [branchId, slot, expires, , signature] = fields;
  if (
    fields.length !== 5 ||
    !valid(mac("scan:" + fields.slice(0, 4).join(".") + ":" + fingerprint), signature ?? "") ||
    Number(expires) <= now
  )
    throw forbidden("Lượt quét không hợp lệ hoặc đã hết hạn. Quét lại mã tại quầy.");
  const message = clockMessage(input.pass, input.username, input.id, input.action, input.photo);
  if (
    !verify(
      "sha256",
      Buffer.from(message),
      { key, dsaEncoding: "ieee-p1363" },
      Buffer.from(input.signature, "base64"),
    )
  )
    throw forbidden("Không xác thực được thiết bị. Vui lòng quét lại.");
  return { branchId, fingerprint, qrSlot: Number(slot), expiresAt: Number(expires) };
}
