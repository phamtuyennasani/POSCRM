// Mã PIN của nhân viên gồm đúng 4 chữ số (0.3.11). Dùng chung cho máy chủ và giao diện.
export const PIN_LENGTH = 4;

export function isValidPin(pin: string): boolean {
  return new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin);
}
