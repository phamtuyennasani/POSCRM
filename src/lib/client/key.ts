// Mã chống trùng cho mỗi lần bấm (gửi kèm tiêu đề Idempotency-Key).
// Không dùng crypto.randomUUID vì trình duyệt chỉ có hàm đó khi mở qua https hoặc localhost,
// còn máy trong quán mở bằng địa chỉ http://192.168.x.x.
export function newKey(prefix = "k"): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return `${prefix}-${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}
