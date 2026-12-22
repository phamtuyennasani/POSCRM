"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, Notice } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Switch } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { useApi } from "@/lib/client/use-api";
import { removeDiacritics } from "@/lib/text";
import { buildVietQr, VIETQR_BANKS, validateVietQrInput } from "@/modules/payments/vietqr";
import type { SettingsMap } from "@/modules/settings/registry";

type Set = <K extends keyof SettingsMap>(k: K, v: SettingsMap[K]) => void;
type Kind = "CASH" | "BANK" | "CARD" | "APP";

interface Method {
  id: string;
  kind: Kind;
  name: string;
  active: boolean;
  bank: { bankBin: string; bankName: string; accountNo: string; accountName: string } | null;
  terminals: string[];
}

const KIND_TEXT: Record<Kind, string> = {
  CASH: "Có tiền thừa, vào két, mở két khi thu",
  BANK: "Hiện mã VietQR đúng số tiền; thu ngân xác nhận khi thấy tiền về",
  CARD: "Quẹt trên máy POS của ngân hàng; ghi máy POS, loại thẻ, mã chuẩn chi",
  APP: "Chỉ dùng cho đơn từ app giao đồ ăn; không vào két, theo dõi ở Bán hàng → Đối soát app",
};

// Thẻ "Thanh toán" (1B.3.4 đến 1B.3.6, 1B.3.13): hình thức thanh toán, tài khoản nhận chuyển khoản,
// máy POS quẹt thẻ, mặc định khi mở màn thanh toán, in hóa đơn và két tiền.
export function PaymentTab({ s, set }: { s: SettingsMap; set: Set }) {
  const { data, reload } = useApi<{ methods: Method[] }>("/api/admin/payment-methods");
  const [edit, setEdit] = useState<Method | null>(null);
  const list = data?.methods ?? [];
  const bank = list.find((m) => m.kind === "BANK");

  async function toggle(m: Method, active: boolean) {
    try {
      await apiFetch(`/api/admin/payment-methods/${m.id}`, {
        method: "PUT",
        body: { name: m.name, active },
      });
      reload();
    } catch (e) {
      toast.error("Chưa lưu được", errorMessage(e));
    }
  }

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[3fr_2fr]">
      <Card className="pb-5">
        <CardHeader
          title="Hình thức thanh toán"
          description="Thu ngân thấy các hình thức đang dùng trên màn thanh toán. Sửa xong lưu ngay."
        />
        {bank?.active && !bank.bank ? (
          <Notice tone="gold" className="mx-5 mt-4">
            Chưa có tài khoản nhận chuyển khoản: màn thanh toán và tạm tính chưa hiện được mã
            VietQR. Bấm “Chuyển khoản” để thêm.
          </Notice>
        ) : null}
        <div className="mt-3 overflow-x-auto px-5">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line-soft text-left text-xs text-subtle">
                <th className="py-2 pr-3 font-semibold">Hình thức</th>
                <th className="py-2 pr-3 font-semibold">Chi tiết</th>
                <th className="py-2 font-semibold">Đang dùng</th>
              </tr>
            </thead>
            <tbody>
              {list.map((m) => (
                <tr key={m.id} className="border-b border-line-soft last:border-0">
                  <td className="py-3 pr-3 align-top">
                    {m.kind === "CASH" ? (
                      <span className="font-semibold">{m.name}</span>
                    ) : (
                      <button
                        type="button"
                        className="text-left font-semibold text-brand-700 hover:underline"
                        onClick={() => setEdit(m)}
                        data-testid={`sua-hinh-thuc-${m.kind}`}
                      >
                        {m.name}
                      </button>
                    )}
                  </td>
                  <td className="py-3 pr-3 align-top text-ink-2">
                    {m.kind === "BANK" ? (
                      m.bank ? (
                        <span className="num">
                          {m.bank.bankName} · {m.bank.accountNo} · {m.bank.accountName}
                        </span>
                      ) : (
                        <Badge tone="gold">Chưa cài tài khoản</Badge>
                      )
                    ) : m.kind === "CARD" ? (
                      m.terminals.length ? (
                        `Máy POS: ${m.terminals.join(", ")}`
                      ) : (
                        <span className="text-subtle">Chưa khai máy POS (không bắt chọn máy)</span>
                      )
                    ) : null}
                    <div className="text-xs text-subtle">{KIND_TEXT[m.kind]}</div>
                  </td>
                  <td className="py-3 align-top">
                    {m.kind === "APP" ? (
                      <span className="text-xs text-subtle">Tự có ở đơn app</span>
                    ) : (
                      <Switch
                        checked={m.active}
                        onChange={(v) => void toggle(m, v)}
                        label={`${m.name} đang dùng`}
                      />
                    )}
                  </td>
                </tr>
              ))}
              <tr>
                <td className="py-3 pr-3 align-top font-semibold text-subtle">Điểm, voucher</td>
                <td className="py-3 pr-3 text-xs text-subtle" colSpan={2}>
                  Làm cùng khách hàng thân thiết ở giai đoạn 3.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="pb-5">
        <CardHeader title="Mặc định khi thanh toán" description="Lưu bằng nút Lưu ở trên cùng." />
        <div className="mt-4 grid gap-4 px-5 sm:grid-cols-2">
          <Field label="Hình thức chọn sẵn">
            <Select
              value={s["payment.defaultMethod"]}
              onChange={(e) =>
                set("payment.defaultMethod", e.target.value as SettingsMap["payment.defaultMethod"])
              }
            >
              <option value="CASH">Tiền mặt</option>
              <option value="BANK">Chuyển khoản</option>
              <option value="CARD">Thẻ</option>
            </Select>
          </Field>
          <Field label="Tiền khách đưa (tiền mặt)">
            <Select
              value={s["payment.defaultAmount"]}
              onChange={(e) =>
                set("payment.defaultAmount", e.target.value as SettingsMap["payment.defaultAmount"])
              }
            >
              <option value="exact">Bằng đúng số phải trả</option>
              <option value="empty">Để trống, thu ngân tự nhập</option>
            </Select>
          </Field>
          <Field label="Số liên hóa đơn" hint="In lại hóa đơn luôn in một liên">
            <Select
              value={String(s["receipt.copies"])}
              onChange={(e) => set("receipt.copies", Number(e.target.value))}
            >
              <option value="1">1 liên</option>
              <option value="2">2 liên</option>
              <option value="3">3 liên</option>
            </Select>
          </Field>
        </div>
        <div className="mt-4 flex flex-col gap-3 px-5">
          <Switch
            checked={s["receipt.autoPrint"]}
            onChange={(v) => set("receipt.autoPrint", v)}
            text="Tự in hóa đơn khi thu đủ tiền"
          />
          <Switch
            checked={s["payment.openDrawerOnCash"]}
            onChange={(v) => set("payment.openDrawerOnCash", v)}
            disabled={s["receipt.printVia"] === "browser"}
            text="Tự mở két khi thu tiền mặt"
          />
          {s["receipt.printVia"] === "browser" ? (
            <p className="text-xs text-subtle">
              Hóa đơn đang in bằng hộp thoại của trình duyệt nên phần mềm không tự mở được két. Đổi
              cách in ở{" "}
              <Link
                href="/quan-ly/khu-che-bien"
                className="font-semibold text-brand-700 hover:underline"
              >
                Khu chế biến, máy in
              </Link>
              .
            </p>
          ) : null}
          <p className="text-xs text-subtle">
            Thu ngân vẫn bỏ chọn được từng lần trên màn thanh toán. Mã QR chuyển khoản trên tạm tính
            bật tắt ở{" "}
            <Link href="/quan-ly/mau-in" className="font-semibold text-brand-700 hover:underline">
              Mẫu in → Tạm tính
            </Link>
            . Đổi cách tự chốt món khi thu tiền ở thẻ “Gọi món, bếp”.
          </p>
        </div>
      </Card>

      {edit?.kind === "BANK" ? (
        <BankDialog method={edit} onClose={() => setEdit(null)} onSaved={reload} />
      ) : edit ? (
        <MethodDialog method={edit} onClose={() => setEdit(null)} onSaved={reload} />
      ) : null}
    </div>
  );
}

/** Tên chủ tài khoản như app ngân hàng hiện: chữ in hoa không dấu. */
const holderName = (v: string) => removeDiacritics(v).toUpperCase();

function BankDialog({
  method,
  onClose,
  onSaved,
}: {
  method: Method;
  onClose: () => void;
  onSaved: () => void;
}) {
  const init = method.bank;
  const known = init ? VIETQR_BANKS.some((b) => b.bin === init.bankBin) : true;
  const [name, setName] = useState(method.name);
  const [bin, setBin] = useState(init?.bankBin ?? "");
  const [other, setOther] = useState(!known);
  const [bankName, setBankName] = useState(init?.bankName ?? "");
  const [accountNo, setAccountNo] = useState(init?.accountNo ?? "");
  const [accountName, setAccountName] = useState(init?.accountName ?? "");
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState<{ data: string; url: string } | null>(null);

  const error = bin || accountNo ? validateVietQrInput({ bin, accountNo }) : null;
  const ready = !!bin && !!accountNo && !error;
  const payload = ready ? buildVietQr({ bin, accountNo }) : null;
  useEffect(() => {
    if (!payload) return;
    let alive = true;
    void QRCode.toDataURL(payload, { margin: 1, width: 240 }).then(
      (url) => alive && setQr({ data: payload, url }),
    );
    return () => {
      alive = false;
    };
  }, [payload]);

  async function save(clear = false) {
    setBusy(true);
    try {
      await apiFetch(`/api/admin/payment-methods/${method.id}`, {
        method: "PUT",
        body: {
          name,
          active: method.active,
          config: clear
            ? null
            : {
                bankBin: bin,
                bankName: other ? bankName : (VIETQR_BANKS.find((b) => b.bin === bin)?.short ?? ""),
                accountNo,
                accountName: holderName(accountName),
              },
        },
      });
      toast.success(clear ? "Đã bỏ tài khoản nhận" : "Đã lưu tài khoản nhận chuyển khoản");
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
      title="Chuyển khoản VietQR"
      description="Tài khoản của quán nhận tiền khách chuyển. Mã QR trên màn thanh toán và tạm tính điền sẵn số tiền, nội dung là mã đơn."
      footer={
        <>
          {init ? (
            <Button
              variant="danger"
              onClick={() => void save(true)}
              disabled={busy}
              className="mr-auto"
            >
              Bỏ tài khoản
            </Button>
          ) : null}
          <Button variant="ghost" onClick={onClose}>
            Đóng
          </Button>
          <Button
            variant="primary"
            onClick={() => void save()}
            disabled={!ready || !name.trim()}
            loading={busy}
          >
            Lưu
          </Button>
        </>
      }
    >
      <div className="grid gap-5 sm:grid-cols-[1fr_220px]">
        <div className="flex flex-col gap-3">
          <Field label="Tên hiển thị">
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Ngân hàng" required>
            <Select
              value={other ? "other" : bin}
              onChange={(e) => {
                if (e.target.value === "other") {
                  setOther(true);
                  setBin("");
                } else {
                  setOther(false);
                  setBin(e.target.value);
                }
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
            <div className="grid grid-cols-2 gap-3">
              <Field label="Mã BIN" required hint="6 số, hỏi ngân hàng hoặc xem trên napas.com.vn">
                <Input
                  inputMode="numeric"
                  value={bin}
                  onChange={(e) => setBin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                />
              </Field>
              <Field label="Tên ngân hàng">
                <Input value={bankName} onChange={(e) => setBankName(e.target.value)} />
              </Field>
            </div>
          ) : null}
          <Field label="Số tài khoản" required error={error}>
            <Input
              inputMode="numeric"
              value={accountNo}
              onChange={(e) => setAccountNo(e.target.value.replace(/\s/g, ""))}
              className="num"
            />
          </Field>
          <Field
            label="Tên chủ tài khoản"
            hint="Viết như app ngân hàng hiện, ví dụ NGUYEN VAN MINH"
          >
            <Input
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              onBlur={() => setAccountName(holderName(accountName))}
            />
          </Field>
        </div>
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="flex h-[220px] w-[220px] items-center justify-center rounded-[14px] border border-line bg-white p-2">
            {payload && qr?.data === payload ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={qr.url} alt="Mã QR thử" className="h-full w-full" />
            ) : (
              <span className="px-4 text-xs text-subtle">
                Chọn ngân hàng và nhập số tài khoản để xem mã thử
              </span>
            )}
          </div>
          <p className="text-xs text-subtle">
            Quét thử bằng app ngân hàng: phải hiện đúng tên chủ tài khoản của quán rồi mới lưu.
          </p>
        </div>
      </div>
    </Dialog>
  );
}

function MethodDialog({
  method,
  onClose,
  onSaved,
}: {
  method: Method;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(method.name);
  const [terminals, setTerminals] = useState<string[]>(method.terminals);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

  function addTerminal() {
    const v = draft.trim();
    if (!v || terminals.includes(v)) return;
    setTerminals([...terminals, v]);
    setDraft("");
  }

  async function save() {
    setBusy(true);
    try {
      await apiFetch(`/api/admin/payment-methods/${method.id}`, {
        method: "PUT",
        body: {
          name,
          active: method.active,
          ...(method.kind === "CARD" ? { config: { terminals } } : {}),
        },
      });
      toast.success("Đã lưu hình thức thanh toán");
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
      size="md"
      title={method.name}
      description={KIND_TEXT[method.kind]}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Đóng
          </Button>
          <Button
            variant="primary"
            onClick={() => void save()}
            disabled={!name.trim()}
            loading={busy}
          >
            Lưu
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Tên hiển thị">
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        {method.kind === "CARD" ? (
          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-semibold text-ink-2">Máy POS của ngân hàng</span>
            {terminals.map((t) => (
              <div
                key={t}
                className="flex items-center gap-2 rounded-[11px] border border-line px-3 py-2 text-sm"
              >
                <span className="flex-1">{t}</span>
                <button
                  type="button"
                  className="text-[13px] font-semibold text-danger-700 hover:underline"
                  onClick={() => setTerminals(terminals.filter((x) => x !== t))}
                >
                  Bỏ
                </button>
              </div>
            ))}
            <div className="flex gap-2">
              <Input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addTerminal())}
                placeholder="Ví dụ: POS Vietcombank"
              />
              <Button onClick={addTerminal} disabled={!draft.trim()}>
                Thêm máy
              </Button>
            </div>
            <p className="text-xs text-subtle">
              Có khai máy POS thì thu ngân phải chọn máy khi ghi nhận thẻ, để kết ca đối chiếu với
              phiếu tổng kết của từng máy.
            </p>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
