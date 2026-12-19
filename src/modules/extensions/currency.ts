// Số tiền gốc lưu dưới dạng nguyên theo đơn vị nhỏ nhất (ví dụ 1 USD = 100 cent).
export function decimals(code: string) {
  return (
    new Intl.NumberFormat("en", { style: "currency", currency: code }).resolvedOptions()
      .maximumFractionDigits ?? 2
  );
}
export function minorUnits(text: string, code: string) {
  const d = decimals(code),
    parts = text.trim().replace(",", ".").split(".");
  if (
    parts.length > 2 ||
    !/^\d+$/.test(parts[0]) ||
    !/^\d*$/.test(parts[1] ?? "") ||
    (parts[1]?.length ?? 0) > d
  )
    return null;
  const units = Number(parts[0] + (parts[1] ?? "").padEnd(d, "0"));
  return Number.isSafeInteger(units) && units <= 2147483647 ? units : null;
}
export function foreignText(minor: number, code: string) {
  return (
    (minor / 10 ** decimals(code)).toLocaleString("vi-VN", {
      maximumFractionDigits: decimals(code),
    }) +
    " " +
    code
  );
}
export function converted(minor: number, code: string, rate: string) {
  const [whole, fraction = ""] = rate.split(".");
  const micros = BigInt(whole + fraction.padEnd(6, "0"));
  const scale = BigInt(10 ** decimals(code)) * BigInt(1000000);
  return Number((BigInt(minor) * micros + scale / BigInt(2)) / scale);
}
