"use client";

import { useId, useState, type ReactNode } from "react";
import { Copy, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi } from "@/lib/client/branch-scope";
import { GATEWAYS, memoLead, virtualOnly, type Gateway } from "@/modules/payments/gateway-names";
import type { GatewaySettings } from "@/modules/payments/gateways";
import { BankFields, bankPayload, bankReady, EMPTY_BANK, type BankValue } from "./bank-fields";

export type Row = GatewaySettings["gateways"][number];

export const when = (iso: string) =>
  new Date(iso).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" });

export function NoDomain() {
  return (
    <Notice>
      Máy chủ này chưa có tên miền HTTPS nên các cổng chưa gọi tới được. Lên VPS có tên miền thì địa
      chỉ webhook tự hiện ở đây.
    </Notice>
  );
}

// Tên ô và mục cần chọn theo đúng trang tạo webhook của từng cổng
const GUIDE: Record<
  Gateway,
  {
    account: string;
    url: string;
    choices: [string, string][];
    keyStep: string;
    key: string;
    keyHint: string;
    /** Cổng cho dán khóa của mình vào thì tạo khóa ngay tại đây; Pay2S thì tự cấp mã. */
    ownKey: boolean;
  }
> = {
  PAY2S: {
    account: "Nhập đúng số đã liên kết trên Pay2S, kể cả khi đó là tài khoản định danh.",
    url: "Địa chỉ webhook, dán vào ô Endpoint",
    choices: [
      ["Sự kiện", "Nhận tiền"],
      ["Lọc theo mã thanh toán", "Không bật"],
    ],
    keyStep: "Dán mã về đây",
    key: "Mã bí mật của webhook (Token)",
    keyHint:
      "Mã này do Pay2S cấp nên không tạo ở đây được. Pay2S chỉ hiện một lần khi tạo webhook.",
    ownKey: false,
  },
  SEPAY: {
    account: "Nhập đúng số đã nối trên SePay.",
    url: "Địa chỉ webhook, dán vào ô URL",
    choices: [
      ["Loại sự kiện", "Tiền vào"],
      ["Content-Type", "application/json"],
      ["Tự động gửi lại khi server trả lỗi", "Bật"],
      ["Bỏ qua giao dịch không có mã", "Không bật"],
      ["Tiền tố mã thanh toán", "Để trống"],
      ["Bảo mật", "HMAC-SHA256"],
      ["Secret Key", "Khóa tạo ở bước 3"],
    ],
    keyStep: "Khóa ký webhook",
    key: "Khóa ký webhook (Secret Key)",
    keyHint: "Bấm Tạo khóa rồi dán sang SePay, hoặc dán khóa SePay đã tạo vào đây.",
    ownKey: true,
  },
};

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";

/** Khóa ngẫu nhiên 40 ký tự, bỏ các chữ dễ nhìn nhầm (0 O, 1 l I) phòng khi phải gõ tay. */
function randomKey() {
  let out = "";
  while (out.length < 40)
    for (const n of crypto.getRandomValues(new Uint8Array(64)))
      // Bỏ phần dư để mọi ký tự có cơ hội như nhau
      if (n < 256 - (256 % LETTERS.length) && out.length < 40) out += LETTERS[n % LETTERS.length];
  return out;
}

async function copyText(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(done);
  } catch {
    toast.error("Trình duyệt không cho chép", "Bôi đen rồi chép bằng tay.");
  }
}

function Step({ no, title, children }: { no: number; title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h3 id={id} className="flex items-center gap-2.5 text-[15px] font-semibold">
        <span
          aria-hidden
          className="num grid size-6 shrink-0 place-items-center rounded-full bg-brand-100 text-xs font-bold text-brand-800"
        >
          {no}
        </span>
        {title}
      </h3>
      <div className="flex flex-col gap-4 sm:pl-[34px]">{children}</div>
    </section>
  );
}

// Hộp cài một cổng, xếp theo đúng thứ tự người ta làm: khai tài khoản, tạo webhook bên kia, dán khóa về.
export function GatewayDialog({
  row,
  sample,
  onClose,
  onSaved,
}: {
  row: Row;
  sample: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const apiFetch = useBranchApi();
  const name = GATEWAYS[row.id];
  const guide = GUIDE[row.id];
  const [bank, setBank] = useState<BankValue>(row.bank ?? EMPTY_BANK);
  const [key, setKey] = useState("");
  // Khóa vừa tạo phải nhìn thấy được để dán sang SePay; khóa dán từ nơi khác thì vẫn che
  const [made, setMade] = useState(false);
  const [busy, setBusy] = useState(false);
  const lead = memoLead(row.id, bank.bankBin);
  const virtual = virtualOnly(row.id, bank.bankBin);

  async function save() {
    setBusy(true);
    try {
      const next = await apiFetch<GatewaySettings>("/api/admin/gateways", {
        method: "PUT",
        body: { ...bankPayload(bank), provider: row.id, key },
      });
      const on = next.gateways.find((g) => g.id === row.id)?.enabled;
      toast.success(on ? `Đã lưu, ${name} đang bật` : `Đã lưu, ${name} đang tắt`);
      onSaved();
      onClose();
    } catch (e) {
      toast.error("Chưa lưu được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={`Kết nối ${name}`}
      description="Chỉ nhận tin báo tiền vào. Không giữ mật khẩu ngân hàng, không chuyển tiền đi được."
      footer={
        <>
          <Button onClick={onClose}>Đóng</Button>
          <Button
            variant="primary"
            onClick={() => void save()}
            disabled={!bankReady(bank) || (!row.keyAt && !key.trim())}
            loading={busy}
            data-testid="luu-cong"
          >
            {row.ready ? "Lưu" : "Lưu và bật"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        <Step no={1} title="Tài khoản nhận tiền">
          <BankFields
            value={bank}
            onChange={setBank}
            letters={!!virtual}
            note={
              virtual ? (
                <Notice className="mt-1">
                  Với {virtual}, SePay chỉ báo tiền vào tài khoản ảo. Nhập{" "}
                  <b>số tài khoản ảo (VA)</b> đã tạo trên SePay, không nhập số tài khoản chính.
                </Notice>
              ) : (
                <p>{guide.account}</p>
              )
            }
          />
        </Step>

        <Step no={2} title={`Tạo webhook trên ${name}`}>
          <Field label={guide.url} group>
            {row.webhook ? (
              <div className="flex gap-2">
                <Input
                  readOnly
                  aria-label="Địa chỉ webhook"
                  value={row.webhook}
                  onFocus={(e) => e.currentTarget.select()}
                />
                <Button onClick={() => void copyText(row.webhook!, "Đã chép địa chỉ webhook")}>
                  <Copy size={16} aria-hidden /> Chép
                </Button>
              </div>
            ) : (
              <NoDomain />
            )}
          </Field>
          <div className="flex flex-col gap-2">
            <p className="text-[13px] font-semibold text-ink-2">Các mục cần chọn</p>
            <dl className="rounded-xl border border-line px-4 py-1.5 text-[13px] sm:columns-2 sm:gap-x-8">
              {guide.choices.map(([label, value]) => (
                <div
                  key={label}
                  className="flex break-inside-avoid items-baseline justify-between gap-3 py-1.5"
                >
                  <dt className="text-subtle">{label}</dt>
                  <dd className="shrink-0 font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="text-xs text-subtle">
              Không lọc theo mã thì khoản khách ghi sai nội dung vẫn được báo về cho thu ngân xử lý.
            </p>
          </div>
        </Step>

        <Step no={3} title={guide.keyStep}>
          <Field
            label={guide.key}
            group
            required={!row.keyAt}
            hint={
              row.keyAt
                ? `Đã lưu lúc ${when(row.keyAt)}. Phần mềm không hiện lại khóa này; để trống là giữ khóa đang dùng.`
                : `${guide.keyHint} Lưu xong phần mềm cũng không hiện lại.`
            }
          >
            <div className="flex flex-wrap gap-2 sm:flex-nowrap">
              <Input
                aria-label={guide.key}
                type={made ? "text" : "password"}
                autoComplete="new-password"
                spellCheck={false}
                value={key}
                onFocus={(e) => made && e.currentTarget.select()}
                onChange={(e) => {
                  setKey(e.target.value);
                  setMade(false);
                }}
                placeholder={row.keyAt ? "Dán khóa mới nếu muốn thay" : `Dán khóa từ ${name}`}
                data-testid="khoa-cong"
              />
              {made ? (
                <Button onClick={() => void copyText(key, "Đã chép khóa ký webhook")}>
                  <Copy size={16} aria-hidden /> Chép
                </Button>
              ) : null}
              {guide.ownKey ? (
                <Button
                  onClick={() => {
                    setKey(randomKey());
                    setMade(true);
                  }}
                >
                  <KeyRound size={16} aria-hidden /> {made ? "Tạo khóa khác" : "Tạo khóa"}
                </Button>
              ) : null}
            </div>
          </Field>
          {made ? (
            <Notice>
              Chép khóa này, dán vào ô <b>Secret Key</b> ở bước Bảo mật trên {name}, rồi mới bấm
              Lưu.
              {row.keyAt ? " Lưu xong khóa cũ hết tác dụng ngay." : ""} Hai bên khác khóa thì tiền
              về sẽ không báo.
            </Notice>
          ) : null}
        </Step>

        <p className="border-t border-line-soft pt-4 text-[13px] text-subtle">
          Khi bật, nội dung chuyển khoản có thêm mã chi nhánh, ví dụ{" "}
          <b className="num text-ink">{lead + sample}</b>.
          {lead ? " Chữ SEVQR là do SePay đòi với tài khoản VietinBank, thiếu là không báo." : ""}
        </p>
      </div>
    </Dialog>
  );
}
