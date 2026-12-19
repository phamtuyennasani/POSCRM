// Lớp đọc chữ hiển thị cho khách (0.8.5): tên món, mô tả, tên nhóm... đọc qua đây thay vì đọc thẳng cột.
// Cột gốc luôn là tiếng Việt. Bản dịch (khi quán cần, ví dụ menu tiếng Anh ở GĐ6) lưu trong cột JSON
// `translations` dạng { "en": { "name": "...", "description": "..." } }. Thiếu bản dịch thì dùng tiếng Việt.

export const DEFAULT_LANG = "vi";
export const SUPPORTED_LANGS = ["vi", "en", "zh", "ko", "ja"] as const;
export type Lang = (typeof SUPPORTED_LANGS)[number];

export const languages: Record<Lang, string> = {
  vi: "Tiếng Việt",
  en: "English",
  zh: "中文",
  ko: "한국어",
  ja: "日本語",
};
type Translations = Partial<Record<string, Partial<Record<string, unknown>>>>;

export function normalizeLang(input: string | null | undefined): Lang {
  const code = (input ?? "").toLowerCase().slice(0, 2);
  return (SUPPORTED_LANGS as readonly string[]).includes(code) ? (code as Lang) : DEFAULT_LANG;
}

/** Lấy chữ hiển thị của một trường theo ngôn ngữ; không có bản dịch thì trả chữ tiếng Việt gốc. */
export function displayText<T extends object>(
  row: T & { translations?: unknown },
  field: keyof T & string,
  lang: string = DEFAULT_LANG,
): string {
  const original = row[field];
  const base = original === null || original === undefined ? "" : String(original);
  const l = normalizeLang(lang);
  if (l === DEFAULT_LANG) return base;
  const tr = row.translations as Translations | null | undefined;
  const value = tr?.[l]?.[field];
  return typeof value === "string" && value.trim() !== "" ? value : base;
}
