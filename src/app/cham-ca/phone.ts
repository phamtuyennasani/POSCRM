import { clockMessage } from "@/modules/staff/clock-shared";
import { apiFetch } from "@/lib/client/api";
import { newKey } from "@/lib/client/key";

const encode = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)));

function result<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Dùng khóa ký không xuất được, lưu CryptoKey bằng structured clone. Không nhận mã máy tự khai.
async function device() {
  const open = indexedDB.open("poscrm-clock-v1", 1);
  open.onupgradeneeded = () => open.result.createObjectStore("keys");
  const db = await result(open);
  try {
    const existing: CryptoKeyPair | undefined = await result(
      db.transaction("keys").objectStore("keys").get("device"),
    );
    if (existing) return existing;
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, [
      "sign",
      "verify",
    ]);
    // Nếu hai thẻ đăng ký cùng lúc, cả hai phải dùng khóa đã lưu đầu tiên.
    const tx = db.transaction("keys", "readwrite"),
      store = tx.objectStore("keys");
    const first: CryptoKeyPair | undefined = await result(store.get("device"));
    if (first) return first;
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      store.add(pair, "device");
    });
    return pair;
  } finally {
    db.close();
  }
}

export async function openScan(code: string) {
  if (!window.isSecureContext || !crypto.subtle || !navigator.mediaDevices?.getUserMedia)
    throw new Error(
      "Hãy mở QR bằng trình duyệt có camera qua HTTPS nội bộ của quán. Không dùng địa chỉ HTTP trên điện thoại.",
    );
  const pair = await device().catch(() => {
    throw new Error(
      "Không lưu được khóa thiết bị. Hãy dùng trình duyệt thường, cho phép lưu dữ liệu trang và quét lại.",
    );
  });
  const publicKey = encode(await crypto.subtle.exportKey("spki", pair.publicKey));
  const { pass, remaining } = await apiFetch<{ pass: string; remaining: number }>("/api/clock", {
    body: { op: "scan", code, publicKey },
    idempotencyKey: newKey(),
  });
  return {
    until: Date.now() + remaining,
    async send<T>(
      username: string,
      pin: string,
      punch?: { id: string; action: string; photo: string; requestId: string },
    ) {
      const message = clockMessage(pass, username, punch?.id, punch?.action, punch?.photo);
      const signature = encode(
        await crypto.subtle.sign(
          { name: "ECDSA", hash: "SHA-256" },
          pair.privateKey,
          new TextEncoder().encode(message),
        ),
      );
      return apiFetch<T>("/api/clock", {
        body: {
          pass,
          username,
          pin,
          publicKey,
          signature,
          ...(punch
            ? { op: "punch", id: punch.id, action: punch.action, photo: punch.photo }
            : { op: "lookup" }),
        },
        idempotencyKey: punch?.requestId ?? newKey(),
      });
    },
  };
}
export type PhoneScan = Awaited<ReturnType<typeof openScan>>;
