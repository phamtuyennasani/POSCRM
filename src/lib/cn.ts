import { twMerge } from "tailwind-merge";

/** Ghép lớp Tailwind; lớp truyền sau thắng lớp mặc định cùng loại (ví dụ w-auto thay w-full). */
export function cn(...parts: (string | false | null | undefined)[]): string {
  return twMerge(parts.filter(Boolean).join(" "));
}
