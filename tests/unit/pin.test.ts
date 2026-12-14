import { describe, expect, it } from "vitest";
import { isValidPin, PIN_LENGTH } from "@/modules/auth/pin";

describe("0.3.11 mã PIN đúng 4 chữ số", () => {
  it("chỉ nhận đúng 4 chữ số", () => {
    expect(PIN_LENGTH).toBe(4);
    expect(isValidPin("1234")).toBe(true);
    expect(isValidPin("123")).toBe(false);
    expect(isValidPin("12345")).toBe(false);
    expect(isValidPin("12a4")).toBe(false);
  });
});
