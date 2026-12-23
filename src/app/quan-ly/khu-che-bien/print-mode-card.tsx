"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Printer, PrinterX, ReceiptText } from "lucide-react";
import { SettingSwitch } from "@/components/admin/setting-switch";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Pills } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/client/api";
import { useBranchApi } from "@/lib/client/branch-scope";
import { openSlip } from "@/lib/client/print-slip";
import type { BrowserSlip } from "@/modules/printing/document";
import type { SettingsMap } from "@/modules/settings/registry";

type Via = SettingsMap["receipt.printVia"];

/** Hai lựa chọn in của chi nhánh, đổi là lưu ngay: phiếu bếp có in không, hóa đơn in ở đâu. */
export function PrintModeCard({
  kitchenPrint,
  printVia,
  paper,
  canSettings,
  hasReceiptPrinter,
}: {
  kitchenPrint: boolean;
  printVia: Via;
  paper: 58 | 80;
  canSettings: boolean;
  hasReceiptPrinter: boolean;
}) {
  const router = useRouter();
  const apiFetch = useBranchApi();
  const [busy, setBusy] = useState(false);
  const inBrowser = printVia === "browser";

  async function save(changes: Partial<SettingsMap>, done: string) {
    setBusy(true);
    try {
      await apiFetch("/api/admin/settings", { method: "PUT", body: changes });
      toast.success(done);
      router.refresh();
    } catch (e) {
      toast.error("Chưa lưu được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function testPrint() {
    setBusy(true);
    try {
      openSlip(
        await apiFetch<{ slip: BrowserSlip | null }>("/api/admin/print-test", {
          body: { printerId: null },
        }),
      );
    } catch (e) {
      toast.error("Không in thử được", errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="grid divide-y divide-line lg:grid-cols-2 lg:divide-x lg:divide-y-0">
      <SettingSwitch
        icon={kitchenPrint ? Printer : PrinterX}
        title="In phiếu bếp"
        hint={
          kitchenPrint
            ? "Gửi bếp thì in phiếu ra máy in của từng khu."
            : "Đang tắt in phiếu bếp toàn quán. Các khu vẫn giữ máy in và số bản đã chọn."
        }
        enabled={kitchenPrint}
        disabled={!canSettings || busy}
        onChange={(v) =>
          void save(
            { "kitchen.printEnabled": v },
            v ? "Đã bật in phiếu bếp" : "Đã tắt in phiếu bếp",
          )
        }
      />
      <div className="flex items-start gap-3 p-4 sm:gap-4 sm:p-5">
        <span className="hidden size-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 sm:grid">
          <ReceiptText size={22} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-base font-semibold">In hóa đơn, tạm tính</div>
          <fieldset
            disabled={!canSettings || busy}
            aria-label="In hóa đơn, tạm tính bằng"
            className="mt-2.5 disabled:opacity-60"
          >
            <Pills<Via>
              value={printVia}
              onChange={(v) =>
                v !== printVia &&
                void save(
                  { "receipt.printVia": v },
                  v === "browser" ? "Hóa đơn in bằng trình duyệt" : "Hóa đơn in ra máy in của quán",
                )
              }
              items={[
                { value: "browser", label: "Hộp thoại của trình duyệt" },
                { value: "printer", label: "Máy in của quán" },
              ]}
            />
          </fieldset>
          <p className="mt-2.5 text-sm leading-5 text-subtle">
            {inBrowser
              ? "Máy thu ngân hiện hộp thoại in, chọn máy in đã cài trên máy đó. Không tự mở được két."
              : hasReceiptPrinter
                ? "In ra máy in hóa đơn bên dưới, mở được két. Trạm in mất kết nối thì tự chuyển sang hộp thoại của trình duyệt."
                : "Chưa có máy in nào chọn việc “Hóa đơn, tạm tính” ở danh sách bên dưới nên chưa in được."}
          </p>
          {inBrowser ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <fieldset
                disabled={!canSettings || busy}
                aria-label="Khổ giấy hóa đơn"
                className="disabled:opacity-60"
              >
                <Pills<"80" | "58">
                  value={paper === 58 ? "58" : "80"}
                  onChange={(v) =>
                    Number(v) !== paper &&
                    void save(
                      { "receipt.browserPaper": v === "58" ? 58 : 80 },
                      `Khổ giấy hóa đơn: ${v}mm`,
                    )
                  }
                  items={[
                    { value: "80", label: "Giấy 80mm" },
                    { value: "58", label: "Giấy 58mm" },
                  ]}
                />
              </fieldset>
              <Button onClick={() => void testPrint()} disabled={busy}>
                In thử hóa đơn
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
