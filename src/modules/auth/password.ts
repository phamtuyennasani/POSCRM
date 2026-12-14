import "server-only";
import { hash, verify } from "@node-rs/argon2";

// Băm mã PIN và mật khẩu bằng argon2id (0.3.1). Không bao giờ lưu dạng đọc được.
const OPTIONS = {
  algorithm: 2 /* Argon2id */ as const,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

export async function hashSecret(secret: string): Promise<string> {
  return hash(secret, OPTIONS);
}

export async function verifySecret(
  stored: string | null | undefined,
  secret: string,
): Promise<boolean> {
  if (!stored) return false;
  try {
    return await verify(stored, secret);
  } catch {
    return false;
  }
}

export function isValidPin(pin: string): boolean {
  return /^\d{4,6}$/.test(pin);
}

export function isValidPassword(pw: string): boolean {
  return pw.length >= 8;
}
