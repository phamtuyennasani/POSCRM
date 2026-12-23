import { BRANCH_HEADER } from "@/lib/branch-scope";

// Thu nhỏ ảnh ở trình duyệt trước khi gửi lên máy chủ (ảnh món, logo): cạnh dài tối đa `max` điểm.
export async function shrinkImage(file: File, max = 640, quality = 0.82): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("Không đọc được ảnh"));
      i.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Tải file trả về từ API (xuất Excel) mà vẫn giữ phiên đăng nhập bằng cookie. */
export async function downloadFile(url: string, filename: string, branch?: string) {
  const res = await fetch(url, {
    credentials: "same-origin",
    headers: branch ? { [BRANCH_HEADER]: branch } : undefined,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error?.message ?? `Máy chủ trả lỗi ${res.status}`);
  }
  const blob = await res.blob();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
