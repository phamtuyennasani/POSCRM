// Xử lý chữ tiếng Việt cho tìm kiếm: gõ không dấu vẫn ra ("pho bo" → "Phở bò").

export function removeDiacritics(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D");
}

/** Chuẩn hóa để so khớp: bỏ dấu, chữ thường, gộp khoảng trắng. */
export function searchKey(input: string): string {
  return removeDiacritics(input).toLowerCase().replace(/\s+/g, " ").trim();
}

/** Mọi từ trong câu tìm đều xuất hiện trong chuỗi (không phân biệt dấu, hoa thường). */
export function matchesSearch(haystack: string, query: string): boolean {
  const q = searchKey(query);
  if (!q) return true;
  const h = searchKey(haystack);
  return q.split(" ").every((word) => h.includes(word));
}

/** Chữ viết tắt cho ô tròn: "Lẩu thái hải sản" → "LT", "Mai" → "M". */
export function initials(name: string, max = 2): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 1).toUpperCase();
  return words
    .slice(0, max)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}
