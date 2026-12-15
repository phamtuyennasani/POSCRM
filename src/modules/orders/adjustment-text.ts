import { formatMoney } from "@/lib/format";

// Dùng chung máy chủ và giao diện: hiện cách giảm giá, cách tính thu khác.

/** "5%", "7,5%" hoặc "5.000đ". Giá trị % tính bằng phần vạn: 500 = 5%. */
export function adjustmentText(type: "PERCENT" | "AMOUNT", value: number): string {
  if (type === "AMOUNT") return `${formatMoney(value)}đ`;
  return `${(value / 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%`;
}
