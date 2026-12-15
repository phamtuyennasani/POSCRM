import { splitEven } from "@/lib/money";

// Chia đều theo đầu người (1B.3.7, KE-HOACH 5.4): mỗi phần làm tròn lên tới bước (mặc định 1.000đ),
// người cuối trả phần còn lại để tổng đúng bằng số cần thu. Số quá nhỏ để làm tròn thì chia đều từng đồng.
export function splitShares(amount: number, people: number, step = 1000): number[] {
  if (!Number.isInteger(people) || people < 1) throw new Error("Số người phải là số nguyên dương");
  if (amount <= 0) return Array.from({ length: people }, () => 0);
  if (people === 1) return [amount];
  const share = step > 1 ? Math.ceil(amount / people / step) * step : Math.ceil(amount / people);
  const last = amount - share * (people - 1);
  if (last <= 0) return splitEven(amount, people);
  return [...Array.from({ length: people - 1 }, () => share), last];
}
