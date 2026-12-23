"use client";

import { useId, useState, type ReactNode } from "react";
import { Field, Input, Select } from "@/components/ui/field";
import { removeDiacritics } from "@/lib/text";
import { VIETQR_BANKS, validateVietQrInput } from "@/modules/payments/vietqr";

export interface BankValue {
  bankBin: string;
  bankName: string;
  accountNo: string;
  accountName: string;
}
export const EMPTY_BANK: BankValue = { bankBin: "", bankName: "", accountNo: "", accountName: "" };

/** Tên chủ tài khoản như app ngân hàng hiện: chữ in hoa không dấu. */
export const holderName = (v: string) => removeDiacritics(v).toUpperCase();

/** Đủ và đúng thì trả null; đang gõ dở thì chưa báo lỗi. */
export const bankError = (v: BankValue) =>
  v.bankBin || v.accountNo ? validateVietQrInput({ bin: v.bankBin, accountNo: v.accountNo }) : null;
export const bankReady = (v: BankValue) => !!v.bankBin && !!v.accountNo && !bankError(v);

/** Giá trị gửi lên máy chủ: tên ngân hàng theo danh sách, tên chủ tài khoản đã chuẩn hóa. */
export const bankPayload = (v: BankValue): BankValue => ({
  ...v,
  bankName: VIETQR_BANKS.find((b) => b.bin === v.bankBin)?.short ?? v.bankName,
  accountName: holderName(v.accountName),
});

/**
 * Ngân hàng một hàng, số tài khoản và tên chủ tài khoản chung một hàng. Dùng cho tài khoản VietQR và tài khoản
 * nối với cổng báo tiền. Lời dặn nằm dưới cả hàng để hai ô luôn cao bằng nhau; trên điện thoại mỗi ô một hàng nên
 * lời dặn lên ngay dưới ô của nó (các lớp order).
 */
export function BankFields({
  value,
  onChange,
  note,
  letters = false,
}: {
  value: BankValue;
  onChange: (v: BankValue) => void;
  note?: ReactNode;
  /** Số tài khoản ảo có thể có chữ cái, nên điện thoại phải hiện bàn phím chữ. */
  letters?: boolean;
}) {
  const noteId = useId();
  const [other, setOther] = useState(
    !!value.bankBin && !VIETQR_BANKS.some((b) => b.bin === value.bankBin),
  );
  const set = (part: Partial<BankValue>) => onChange({ ...value, ...part });
  // Vừa chọn ngân hàng, chưa gõ số tài khoản thì chưa phải là sai
  const error = value.accountNo ? bankError(value) : null;
  return (
    <div className="grid items-start gap-x-3 gap-y-4 sm:grid-cols-2">
      <Field label="Ngân hàng" required className="sm:col-span-2">
        <Select
          value={other ? "other" : value.bankBin}
          onChange={(e) => {
            const v = e.target.value;
            setOther(v === "other");
            set({ bankBin: v === "other" ? "" : v });
          }}
        >
          <option value="">Chọn ngân hàng</option>
          {VIETQR_BANKS.map((b) => (
            <option key={b.bin} value={b.bin}>
              {b.short} · {b.name}
            </option>
          ))}
          <option value="other">Ngân hàng khác (nhập mã BIN)</option>
        </Select>
      </Field>
      {other ? (
        <>
          <Field label="Mã BIN" required className="order-1">
            <Input
              inputMode="numeric"
              value={value.bankBin}
              onChange={(e) => set({ bankBin: e.target.value.replace(/\D/g, "").slice(0, 6) })}
              placeholder="6 chữ số"
              className="num"
            />
          </Field>
          <Field label="Tên ngân hàng" className="order-3 sm:order-2">
            <Input value={value.bankName} onChange={(e) => set({ bankName: e.target.value })} />
          </Field>
          <p className="order-2 -mt-2 text-xs text-subtle sm:order-3 sm:col-span-2">
            Hỏi ngân hàng hoặc xem mã BIN trên napas.com.vn.
          </p>
        </>
      ) : null}
      <Field label="Số tài khoản" required className="order-4">
        <Input
          inputMode={letters ? "text" : "numeric"}
          autoComplete="off"
          value={value.accountNo}
          onChange={(e) => set({ accountNo: e.target.value.replace(/\s/g, "") })}
          aria-invalid={!!error}
          aria-describedby={error || note ? noteId : undefined}
          className="num"
        />
      </Field>
      <Field label="Tên chủ tài khoản" className="order-6 sm:order-5">
        <Input
          autoComplete="off"
          value={value.accountName}
          onChange={(e) => set({ accountName: e.target.value })}
          onBlur={() => set({ accountName: holderName(value.accountName) })}
          placeholder="Ví dụ: NGUYEN VAN MINH"
        />
      </Field>
      {error || note ? (
        <div
          id={noteId}
          className="order-5 -mt-2 flex flex-col gap-2 text-xs text-subtle sm:order-6 sm:col-span-2"
        >
          {error ? <p className="text-danger-700">{error}</p> : null}
          {note}
        </div>
      ) : null}
    </div>
  );
}
