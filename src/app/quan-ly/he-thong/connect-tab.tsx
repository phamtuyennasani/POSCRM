"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Notice } from "@/components/ui/card";
import { toast } from "@/components/ui/toast";
import { apiFetch, errorMessage } from "@/lib/client/api";
import { useApi } from "@/lib/client/use-api";
import type { SystemAlert } from "@/modules/system/alerts";

// Kết nối, thiết bị (1B.7.3, 1B.7.4): địa chỉ cố định của máy chủ, mã QR mở phần mềm,
// cách thêm biểu tượng mở nhanh trên từng loại thiết bị.

interface AddressInfo {
  saved: string | null;
  current: string[];
  alerts: SystemAlert[];
  port: number;
}

const DEVICES = [
  {
    title: "iPad (Safari)",
    steps: [
      "Quét mã QR bằng máy ảnh của iPad hoặc gõ địa chỉ vào Safari.",
      "Bấm nút Chia sẻ (ô vuông có mũi tên lên) → Thêm vào MH chính → Thêm.",
      "Biểu tượng PosCRM hiện trên màn hình chính, mở ra toàn màn hình.",
    ],
  },
  {
    title: "Tablet Android (Chrome)",
    steps: [
      "Quét mã QR bằng máy ảnh hoặc gõ địa chỉ vào Chrome.",
      "Bấm menu ⋮ → Thêm vào màn hình chính → Thêm.",
      "Mở bằng biểu tượng PosCRM, không cần gõ lại địa chỉ.",
    ],
  },
  {
    title: "Máy tính thu ngân (Chrome hoặc Edge)",
    steps: [
      "Mở địa chỉ trong Chrome hoặc Edge.",
      "Chrome: menu ⋮ → Truyền, lưu và chia sẻ → Tạo lối tắt… → chọn Mở dưới dạng cửa sổ → Tạo. Edge: menu … → Ứng dụng → Cài đặt trang này dưới dạng ứng dụng.",
      "Biểu tượng PosCRM có trên màn hình nền; kéo vào thanh tác vụ để mở nhanh.",
    ],
  },
];

export function ConnectCard() {
  const { data, error, setData } = useApi<AddressInfo>("/api/admin/server-address");
  const [qr, setQr] = useState<{ url: string; img: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    if (error) toast.error("Không tải được địa chỉ máy chủ", error);
  }, [error]);

  const address = data?.saved && data.current.includes(data.saved) ? data.saved : null;
  const url = data && address ? `http://${address}:${data.port}` : null;
  useEffect(() => {
    if (!url) return;
    let alive = true;
    void QRCode.toDataURL(url, { margin: 1, width: 240 }).then(
      (img) => alive && setQr({ url, img }),
    );
    return () => {
      alive = false;
    };
  }, [url]);

  async function choose(a: string) {
    setBusy(a);
    try {
      setData(
        await apiFetch<AddressInfo>("/api/admin/server-address", {
          method: "PUT",
          body: { address: a },
        }),
      );
      toast.success("Đã chọn địa chỉ cho các thiết bị");
    } catch (e) {
      toast.error("Chưa chọn được", errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  const others = data?.current.filter((a) => a !== address) ?? [];
  return (
    <Card className="pb-5">
      <CardHeader
        title="Địa chỉ máy chủ cho các thiết bị"
        description="Các máy trong wifi của quán mở phần mềm bằng địa chỉ này. Đặt trước địa chỉ trên bộ phát wifi để địa chỉ không đổi."
      />
      {data ? (
        <div className="flex flex-col gap-4 px-5 pt-3 text-sm">
          {data.alerts.map((a) => (
            <Notice key={a.key} tone={a.level === "error" ? "red" : "gold"}>
              {a.text}
            </Notice>
          ))}
          {url ? (
            <div className="flex flex-wrap items-center gap-5">
              {qr?.url === url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={qr.img}
                  alt={`Mã QR mở ${url}`}
                  width={160}
                  height={160}
                  className="rounded-[12px] border border-line"
                />
              ) : (
                <div className="h-[160px] w-[160px] rounded-[12px] border border-line bg-sunk" />
              )}
              <div className="flex flex-col gap-1.5">
                <span className="text-[13px] text-subtle">Mở trên máy khác bằng</span>
                <span className="num text-[22px] font-bold">{url}</span>
                <span className="text-xs text-subtle">
                  Quét mã QR bằng máy ảnh của tablet để mở ngay.
                </span>
              </div>
            </div>
          ) : (
            <p className="text-subtle">
              {!data.current.length
                ? "Máy chủ đang không kết nối mạng nội bộ. Cắm dây mạng hoặc vào wifi của quán."
                : data.saved
                  ? "Đặt trước địa chỉ trên bộ phát wifi rồi chọn lại địa chỉ của máy chủ:"
                  : "Chưa chọn địa chỉ. Chọn địa chỉ của máy chủ trong mạng wifi của quán:"}
            </p>
          )}
          {others.length ? (
            <div className="flex flex-wrap items-center gap-2">
              {address ? (
                <span className="text-xs text-subtle">Máy chủ còn có địa chỉ:</span>
              ) : null}
              {others.map((a) => (
                <Button
                  key={a}
                  size="sm"
                  variant={address ? "outline" : "primary"}
                  loading={busy === a}
                  onClick={() => void choose(a)}
                >
                  Dùng {a}:{data.port} cho các thiết bị
                </Button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="mt-5 grid gap-4 border-t border-line-soft px-5 pt-4 md:grid-cols-3">
        {DEVICES.map((d) => (
          <div key={d.title}>
            <div className="mb-1.5 text-[13px] font-bold">Thêm biểu tượng trên {d.title}</div>
            <ol className="flex list-decimal flex-col gap-1 pl-4 text-[13px] text-ink-2">
              {d.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </Card>
  );
}
